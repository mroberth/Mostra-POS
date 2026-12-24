using System.Text;
using PosCore.PrintAgent.Models;

namespace PosCore.PrintAgent.Formatting;

public sealed record EscPosDecodedResult(
    string Codificacion,
    List<DecodedLine> Lineas,
    List<HardwareEventRecord> Eventos,
    string TextoPlano,
    bool TieneDesborde
);

/// <summary>
/// Decodificador real de flujos binarios ESC/POS para el VirtualSink.
/// Reconstruye texto (CP858/Latin1), alineación, negrita, tamaño y detecta
/// eventos físicos de hardware (corte de papel y apertura de cajón).
/// </summary>
public static class EscPosDecoder
{
    static EscPosDecoder()
    {
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
    }

    public static EscPosDecodedResult Decode(
        byte[] data,
        int maxColumns,
        string defaultEncodingName = "cp858")
    {
        var encName = EscPosBuilder.NormalizeEncodingName(defaultEncodingName);
        var enc = EscPosBuilder.ResolveEncoding(encName);

        var align = ThermalAlign.Left;
        var bold = false;
        var doubleWidth = false;
        var doubleHeight = false;

        var lineBytes = new List<byte>(128);
        var lines = new List<DecodedLine>();
        var events = new List<HardwareEventRecord>();
        var now = DateTimeOffset.Now.ToString("yyyy-MM-dd HH:mm:ss");

        void FlushLine(bool forceEmpty = false)
        {
            if (lineBytes.Count == 0 && !forceEmpty)
            {
                return;
            }

            var text = lineBytes.Count > 0 ? enc.GetString(lineBytes.ToArray()) : string.Empty;
            lineBytes.Clear();

            var visualCols = text.Length * (doubleWidth ? 2 : 1);
            var exceeds = visualCols > maxColumns;

            lines.Add(new DecodedLine(
                Texto: text,
                Alineacion: align switch
                {
                    ThermalAlign.Center => "center",
                    ThermalAlign.Right => "right",
                    _ => "left",
                },
                Negrita: bold,
                DobleAncho: doubleWidth,
                DobleAlto: doubleHeight,
                ColumnasVisuales: visualCols,
                ExcedeLimite: exceeds));
        }

        for (var i = 0; i < data.Length; i++)
        {
            var b = data[i];

            if (b == 0x1B && i + 1 < data.Length) // ESC
            {
                var cmd = data[++i];
                switch (cmd)
                {
                    case 0x40: // ESC @ — Inicializar
                        FlushLine();
                        align = ThermalAlign.Left;
                        bold = false;
                        doubleWidth = false;
                        doubleHeight = false;
                        break;

                    case 0x74 when i + 1 < data.Length: // ESC t n — Tabla de caracteres
                        var table = data[++i];
                        if (table == EscPosBuilder.CodePageLatin1Id)
                        {
                            encName = "latin1";
                            enc = EscPosBuilder.ResolveEncoding(encName);
                        }
                        else if (table == EscPosBuilder.CodePageCp858Id)
                        {
                            encName = "cp858";
                            enc = EscPosBuilder.ResolveEncoding(encName);
                        }
                        break;

                    case 0x61 when i + 1 < data.Length: // ESC a n — Alineación
                        var a = data[++i];
                        align = a switch
                        {
                            1 or 49 => ThermalAlign.Center,
                            2 or 50 => ThermalAlign.Right,
                            _ => ThermalAlign.Left,
                        };
                        break;

                    case 0x45 when i + 1 < data.Length: // ESC E n — Negrita
                        var e = data[++i];
                        bold = (e & 0x01) == 0x01;
                        break;

                    case 0x64 when i + 1 < data.Length: // ESC d n — Feed n líneas
                        var count = data[++i];
                        FlushLine();
                        for (var f = 0; f < Math.Min((int)count, 10); f++)
                        {
                            FlushLine(forceEmpty: true);
                        }
                        break;

                    case 0x70 when i + 3 < data.Length: // ESC p m t1 t2 — Pulso cajón
                        var pin = data[++i];
                        var t1 = data[++i];
                        var t2 = data[++i];
                        events.Add(new HardwareEventRecord(
                            Tipo: "cajon_abierto",
                            Detalle: $"Pulso RJ11 enviado (pin {pin}, t1={t1 * 2}ms, t2={t2 * 2}ms)",
                            Timestamp: now));
                        break;
                }

                continue;
            }

            if (b == 0x1D && i + 1 < data.Length) // GS
            {
                var cmd = data[++i];
                switch (cmd)
                {
                    case 0x21 when i + 1 < data.Length: // GS ! n — Tamaño carácter
                        var n = data[++i];
                        doubleHeight = (n & 0x0F) > 0;
                        doubleWidth = ((n >> 4) & 0x0F) > 0;
                        break;

                    case 0x56 when i + 1 < data.Length: // GS V m [n] — Corte
                        FlushLine();
                        var mode = data[++i];
                        var cutKind = mode is 0x42 or 66 or 0x01 or 49 ? "parcial" : "total";
                        if (mode is 65 or 66 or 0x41 or 0x42 && i + 1 < data.Length)
                        {
                            i++; // byte de avance n
                        }
                        events.Add(new HardwareEventRecord(
                            Tipo: "corte",
                            Detalle: $"Corte {cutKind} de papel ejecutado (GS V 0x{mode:X2})",
                            Timestamp: now));
                        break;
                }

                continue;
            }

            if (b == 0x0A) // LF
            {
                FlushLine(forceEmpty: true);
                continue;
            }

            if (b == 0x0D) // CR
            {
                continue;
            }

            lineBytes.Add(b);
        }

        FlushLine();

        // Quitar líneas vacías de cola producto de ESC d 3 antes del corte para vista limpia
        while (lines.Count > 0 && string.IsNullOrEmpty(lines[^1].Texto))
        {
            lines.RemoveAt(lines.Count - 1);
        }

        var plain = string.Join("\n", lines.Select(l => l.Texto));
        var hasOverflow = lines.Any(l => l.ExcedeLimite);

        return new EscPosDecodedResult(encName, lines, events, plain, hasOverflow);
    }

    public static string ToHexDump(byte[] data, int maxBytes = 4096)
    {
        var len = Math.Min(data.Length, maxBytes);
        var sb = new StringBuilder(len * 4);
        for (var offset = 0; offset < len; offset += 16)
        {
            sb.Append($"{offset:X4}  ");
            var rowEnd = Math.Min(offset + 16, len);
            for (var i = offset; i < offset + 16; i++)
            {
                if (i < rowEnd)
                {
                    sb.Append($"{data[i]:X2} ");
                }
                else
                {
                    sb.Append("   ");
                }
                if (i == offset + 7)
                {
                    sb.Append(' ');
                }
            }

            sb.Append(" |");
            for (var i = offset; i < rowEnd; i++)
            {
                var c = data[i];
                sb.Append(c is >= 0x20 and <= 0x7E ? (char)c : '.');
            }
            sb.Append('|');
            if (rowEnd < len)
            {
                sb.AppendLine();
            }
        }

        if (data.Length > maxBytes)
        {
            sb.AppendLine();
            sb.Append($"... ({data.Length - maxBytes} bytes adicionales omitidos en vista Hex)");
        }

        return sb.ToString();
    }
}
