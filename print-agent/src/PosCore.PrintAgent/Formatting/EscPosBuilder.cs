using System.Text;
using PosCore.PrintAgent.Models;

namespace PosCore.PrintAgent.Formatting;

/// <summary>
/// Generador real de comandos binarios ESC/POS:
/// - ESC @ (1B 40): Inicializar impresora
/// - ESC p m t1 t2 (1B 70 00 19 FA): Pulso de apertura de cajón RJ11
/// - ESC t n (1B 74 13 para CP858, 1B 74 10 para WPC1252/Latin1)
/// - ESC a n (1B 61 n): Alineación (0 izq, 1 centro, 2 der)
/// - ESC E n (1B 45 n): Negrita on/off
/// - GS ! n (1D 21 n): Tamaño de carácter (doble ancho/alto)
/// - ESC d n (1B 64 n): Avance de papel
/// - GS V m n (1D 56 42 00): Corte parcial
/// </summary>
public static class EscPosBuilder
{
    public const byte CodePageCp858Id = 0x13;   // 19 = PC858 (Euro + español completo)
    public const byte CodePageLatin1Id = 0x10;  // 16 = WPC1252 / Latin-1 compatible

    static EscPosBuilder()
    {
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
    }

    public static string NormalizeEncodingName(string? encodingName)
    {
        if (string.IsNullOrWhiteSpace(encodingName))
        {
            return "cp858";
        }

        return encodingName.Trim().ToLowerInvariant() switch
        {
            "latin1" or "iso-8859-1" or "iso8859-1" or "wpc1252" or "windows-1252" => "latin1",
            _ => "cp858",
        };
    }

    public static Encoding ResolveEncoding(string normalizedEncodingName)
    {
        // En .NET Core/8 multiplataforma, el código numérico 858 (CP858 / IBM00858)
        // y 28591 (ISO-8859-1 / Latin1) funcionan idéntico en Linux y Windows.
        var codePage = normalizedEncodingName == "latin1" ? 28591 : 858;
        return Encoding.GetEncoding(
            codePage,
            EncoderFallback.ReplacementFallback,
            DecoderFallback.ReplacementFallback);
    }

    public static byte[] Build(
        FormattedDocument document,
        string? encodingName = "cp858",
        bool openDrawer = false,
        bool cutPaper = true)
    {
        var normalizedEnc = NormalizeEncodingName(encodingName);
        var enc = ResolveEncoding(normalizedEnc);
        var tableId = normalizedEnc == "latin1" ? CodePageLatin1Id : CodePageCp858Id;

        using var ms = new MemoryStream(1024);

        // ESC @ — Inicializar
        ms.Write([0x1B, 0x40]);

        // ESC t n — Tabla de caracteres
        ms.Write([0x1B, 0x74, tableId]);

        // ESC p — Pulso cajón si se solicita al imprimir
        if (openDrawer)
        {
            WriteDrawerPulse(ms);
        }

        var currentAlign = ThermalAlign.Left;
        var currentBold = false;
        byte currentSize = 0x00;

        foreach (var line in document.Lines)
        {
            if (line.Align != currentAlign)
            {
                ms.Write([0x1B, 0x61, (byte)line.Align]);
                currentAlign = line.Align;
            }

            if (line.Bold != currentBold)
            {
                ms.Write([0x1B, 0x45, line.Bold ? (byte)0x01 : (byte)0x00]);
                currentBold = line.Bold;
            }

            byte targetSize = 0x00;
            if (line.DoubleHeight) targetSize |= 0x01;
            if (line.DoubleWidth) targetSize |= 0x10;

            if (targetSize != currentSize)
            {
                ms.Write([0x1D, 0x21, targetSize]);
                currentSize = targetSize;
            }

            var bytes = enc.GetBytes(line.Text);
            ms.Write(bytes);
            ms.WriteByte(0x0A); // LF
        }

        // Restablecer atributos
        if (currentSize != 0x00) ms.Write([0x1D, 0x21, 0x00]);
        if (currentBold) ms.Write([0x1B, 0x45, 0x00]);
        if (currentAlign != ThermalAlign.Left) ms.Write([0x1B, 0x61, 0x00]);

        // ESC d 3 — Avance de 3 líneas
        ms.Write([0x1B, 0x64, 0x03]);

        // GS V 66 0 — Corte parcial
        if (cutPaper)
        {
            ms.Write([0x1D, 0x56, 0x42, 0x00]);
        }

        return ms.ToArray();
    }

    public static byte[] BuildDrawerPulse()
    {
        using var ms = new MemoryStream(8);
        ms.Write([0x1B, 0x40]); // ESC @
        WriteDrawerPulse(ms);
        return ms.ToArray();
    }

    private static void WriteDrawerPulse(Stream ms)
    {
        // ESC p m t1 t2 -> pin 2 (0x00), t1=25 (50ms), t2=250 (500ms)
        ms.Write([0x1B, 0x70, 0x00, 0x19, 0xFA]);
    }
}
