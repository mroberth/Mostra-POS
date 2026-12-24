using PosCore.PrintAgent.Formatting;
using PosCore.PrintAgent.Models;
using PosCore.PrintAgent.Samples;
using PosCore.PrintAgent.Sinks;
using Xunit;

namespace PosCore.PrintAgent.Tests;

public sealed class EscPosDecoderAndSinkTests
{
    [Fact]
    public void RoundTrip_SampleTicket_PreservesSpanishCharsAndDetectsHardwareEvents()
    {
        var sample = SampleTickets.Build("ticket_venta", WidthProfiles.Profile80mm, openDrawer: true);
        var formatted = ThermalFormatter.Format(sample);
        var raw = EscPosBuilder.Build(formatted, "cp858", openDrawer: true, cutPaper: true);

        var decoded = EscPosDecoder.Decode(raw, formatted.Columnas, "cp858");

        Assert.Equal("cp858", decoded.Codificacion);
        Assert.Contains("Comercializadora El Ávila C.A.", decoded.TextoPlano);
        Assert.Contains("José Ángel Niño Rodríguez", decoded.TextoPlano);
        Assert.Contains("Café Molido Selección Española", decoded.TextoPlano);
        Assert.Contains("Bs. 11.704,00", decoded.TextoPlano);
        Assert.False(decoded.TieneDesborde);

        Assert.Contains(decoded.Eventos, e => e.Tipo == "cajon_abierto");
        Assert.Contains(decoded.Eventos, e => e.Tipo == "corte");
    }

    [Fact]
    public void Decoder_FlagsLineExceeding32Columns()
    {
        var doc = new FormattedDocument(
            Tipo: "ticket_venta",
            NumeroDocumento: "V-OVF",
            PerfilAncho: WidthProfiles.Profile58mm,
            Columnas: 32,
            Lines: [new FormattedLine("12345678901234567890123456789012345")], // 35 chars > 32
            PlainText: "12345678901234567890123456789012345\n");

        var raw = EscPosBuilder.Build(doc, "cp858");
        var decoded = EscPosDecoder.Decode(raw, maxColumns: 32, "cp858");

        Assert.True(decoded.TieneDesborde);
        Assert.Contains(decoded.Lineas, l => l.ExcedeLimite && l.ColumnasVisuales == 35);
    }

    [Fact]
    public async Task VirtualSink_RespectsFaultStates_AndCapsHistoryAt20()
    {
        var store = new PrinterStateStore(WidthProfiles.Profile80mm, "cp858");
        var sink = new VirtualSink(store);
        var sample = SampleTickets.Build("ticket_venta", WidthProfiles.Profile80mm);
        var formatted = ThermalFormatter.Format(sample);
        var bytes = EscPosBuilder.Build(formatted, "cp858");
        var job = new PrintSinkJob("ticket_venta", "V-1", WidthProfiles.Profile80mm, 42, "cp858", bytes);

        // Sin papel -> falla con SIN_PAPEL
        Assert.True(store.TryUpdateState(PrinterStates.SinPapel, null, null, null, out _));
        var resNoPaper = await sink.SendJobAsync(job);
        Assert.False(resNoPaper.Ok);
        Assert.Equal("SIN_PAPEL", resNoPaper.ErrorCode);

        // Tapa abierta -> falla con TAPA_ABIERTA
        Assert.True(store.TryUpdateState(PrinterStates.TapaAbierta, null, null, null, out _));
        var resCover = await sink.SendJobAsync(job);
        Assert.False(resCover.Ok);
        Assert.Equal("TAPA_ABIERTA", resCover.ErrorCode);

        // Cajón aún abre cuando hay tapa abierta
        var drawerWhileOpen = await sink.SendDrawerPulseAsync(EscPosBuilder.BuildDrawerPulse());
        Assert.True(drawerWhileOpen.Ok);

        // Desconectada -> fallan impresión y cajón
        Assert.True(store.TryUpdateState(PrinterStates.Desconectada, null, null, null, out _));
        Assert.False((await sink.SendJobAsync(job)).Ok);
        Assert.False((await sink.SendDrawerPulseAsync(EscPosBuilder.BuildDrawerPulse())).Ok);

        // Lista -> imprime y mantiene historial máximo de 20
        Assert.True(store.TryUpdateState(PrinterStates.Lista, null, null, null, out _));
        for (var i = 1; i <= 25; i++)
        {
            var r = await sink.SendJobAsync(job with { NumeroDocumento = $"V-{i:D4}" });
            Assert.True(r.Ok);
        }

        Assert.Equal(20, store.HistoryCount);
        Assert.Equal("V-0025", store.GetHistory()[0].NumeroDocumento);
        Assert.Equal("V-0006", store.GetHistory()[^1].NumeroDocumento);
    }

    [Fact]
    public async Task RawSink_WritesRealEscPosBytesToTargetFile()
    {
        var tempFile = Path.Combine(Path.GetTempPath(), $"poscore-raw-test-{Guid.NewGuid():N}.bin");
        try
        {
            var store = new PrinterStateStore(WidthProfiles.Profile80mm, "cp858");
            var sink = new RawSink(tempFile, store);
            var sample = SampleTickets.Build("ticket_venta", WidthProfiles.Profile80mm);
            var formatted = ThermalFormatter.Format(sample);
            var bytes = EscPosBuilder.Build(formatted, "cp858");

            var result = await sink.SendJobAsync(new PrintSinkJob(
                "ticket_venta",
                "V-RAW-01",
                WidthProfiles.Profile80mm,
                42,
                "cp858",
                bytes));

            Assert.True(result.Ok);
            Assert.True(result.PaperCut);
            Assert.Equal(bytes, await File.ReadAllBytesAsync(tempFile));
        }
        finally
        {
            if (File.Exists(tempFile)) File.Delete(tempFile);
        }
    }
}
