using PosCore.PrintAgent.Formatting;
using PosCore.PrintAgent.Models;
using Xunit;

namespace PosCore.PrintAgent.Tests;

public sealed class EscPosEncodingTests
{
    private static bool ContainsSequence(byte[] haystack, byte[] needle)
    {
        return haystack.AsSpan().IndexOf(needle) >= 0;
    }

    [Fact]
    public void Build_EmitsRealEscPosCommands_IncludingInitAlignBoldSizeCutAndDrawer()
    {
        var doc = new FormattedDocument(
            Tipo: "ticket_venta",
            NumeroDocumento: "V-0001",
            PerfilAncho: WidthProfiles.Profile80mm,
            Columnas: 42,
            Lines:
            [
                new FormattedLine("Comercio España", ThermalAlign.Center, Bold: true),
                new FormattedLine("TOTAL Bs.: 1.000,00", ThermalAlign.Left, Bold: true, DoubleHeight: true),
            ],
            PlainText: "Comercio España\nTOTAL Bs.: 1.000,00\n");

        var bytes = EscPosBuilder.Build(doc, encodingName: "cp858", openDrawer: true, cutPaper: true);

        // ESC @ (init)
        Assert.Equal(0x1B, bytes[0]);
        Assert.Equal(0x40, bytes[1]);

        // ESC t 19 (CP858)
        Assert.True(ContainsSequence(bytes, [0x1B, 0x74, 0x13]), "Falta ESC t 19 (CP858).");

        // ESC p (pulso cajón)
        Assert.True(ContainsSequence(bytes, [0x1B, 0x70, 0x00, 0x19, 0xFA]), "Falta ESC p para cajón.");

        // ESC a 1 (centrado)
        Assert.True(ContainsSequence(bytes, [0x1B, 0x61, 0x01]), "Falta ESC a 1 (centrado).");

        // ESC E 1 (negrita on) y ESC E 0 (negrita off)
        Assert.True(ContainsSequence(bytes, [0x1B, 0x45, 0x01]), "Falta ESC E 1 (negrita ON).");
        Assert.True(ContainsSequence(bytes, [0x1B, 0x45, 0x00]), "Falta ESC E 0 (negrita OFF).");

        // GS ! 0x01 (doble alto)
        Assert.True(ContainsSequence(bytes, [0x1D, 0x21, 0x01]), "Falta GS ! 0x01 (doble alto).");

        // GS V 66 0 (corte parcial)
        Assert.True(ContainsSequence(bytes, [0x1D, 0x56, 0x42, 0x00]), "Falta GS V (corte parcial).");
    }

    [Fact]
    public void Build_EncodesSpanishCharactersCorrectlyInCp858()
    {
        var doc = new FormattedDocument(
            Tipo: "ticket_venta",
            NumeroDocumento: "V-ESP",
            PerfilAncho: WidthProfiles.Profile80mm,
            Columnas: 42,
            Lines: [new FormattedLine("ñ Ñ á é í ó ú Bs. €")],
            PlainText: "ñ Ñ á é í ó ú Bs. €\n");

        var bytes = EscPosBuilder.Build(doc, encodingName: "cp858", openDrawer: false, cutPaper: false);

        // En CP858: ñ=0xA4, Ñ=0xA5, á=0xA0, é=0x82, í=0xA1, ó=0xA2, ú=0xA3, €=0xD5
        Assert.Contains((byte)0xA4, bytes); // ñ
        Assert.Contains((byte)0xA5, bytes); // Ñ
        Assert.Contains((byte)0xA0, bytes); // á
        Assert.Contains((byte)0x82, bytes); // é
        Assert.Contains((byte)0xA1, bytes); // í
        Assert.Contains((byte)0xA2, bytes); // ó
        Assert.Contains((byte)0xA3, bytes); // ú
        Assert.Contains((byte)0xD5, bytes); // €
        Assert.True(ContainsSequence(bytes, "Bs."u8.ToArray()), "Falta 'Bs.' en bytes.");
    }

    [Fact]
    public void Build_EncodesSpanishCharactersCorrectlyInLatin1()
    {
        var doc = new FormattedDocument(
            Tipo: "ticket_venta",
            NumeroDocumento: "V-LAT1",
            PerfilAncho: WidthProfiles.Profile80mm,
            Columnas: 42,
            Lines: [new FormattedLine("ñ á Bs.")],
            PlainText: "ñ á Bs.\n");

        var bytes = EscPosBuilder.Build(doc, encodingName: "latin1", openDrawer: false, cutPaper: false);

        // ESC t 16 (WPC1252/Latin1)
        Assert.True(ContainsSequence(bytes, [0x1B, 0x74, 0x10]));
        // En ISO-8859-1: ñ=0xF1, á=0xE1
        Assert.Contains((byte)0xF1, bytes);
        Assert.Contains((byte)0xE1, bytes);
        Assert.True(ContainsSequence(bytes, "Bs."u8.ToArray()));
    }
}
