using PosCore.PrintAgent.Models;
using PosCore.PrintAgent.Security;
using PosCore.PrintAgent.Sinks;
using Xunit;

namespace PosCore.PrintAgent.Tests;

public sealed class ScannerTests
{
    [Theory]
    [InlineData("ean-13", "EAN_13")]
    [InlineData("EAN13", "EAN_13")]
    [InlineData("ean_8", "EAN_8")]
    [InlineData("upc-a", "UPC_A")]
    [InlineData("code128", "CODE_128")]
    [InlineData("qr", "QR_CODE")]
    [InlineData("QR_CODE", "QR_CODE")]
    [InlineData("", "MANUAL")]
    [InlineData(null, "MANUAL")]
    public void ScanFormats_NormalizesExpectedValues(string? input, string expected)
    {
        Assert.Equal(expected, ScanFormats.Normalize(input));
    }

    [Theory]
    [InlineData("webcam", "webcam")]
    [InlineData("MOVIL", "movil")]
    [InlineData("mobile", "movil")]
    [InlineData("manual", "manual")]
    [InlineData(null, "manual")]
    public void ScanOrigins_NormalizesExpectedValues(string? input, string expected)
    {
        Assert.Equal(expected, ScanOrigins.Normalize(input));
    }

    [Fact]
    public void PrinterStateStore_CapsScanHistoryAt30()
    {
        var store = new PrinterStateStore();
        for (var i = 1; i <= 35; i++)
        {
            store.AddScan(new ScanEventRecord($"75910000000{i:D2}", "EAN_13", "manual", "2026-12-23T17:00:00Z"));
        }

        Assert.Equal(PrinterStateStore.MaxScanHistoryItems, store.ScanHistoryCount);
        var items = store.GetScanHistory();
        Assert.Equal("7591000000035", items[0].Codigo);
        Assert.Equal("7591000000006", items[^1].Codigo);
    }

    [Fact]
    public void LocalNetworkHelper_GeneratesValidSelfSignedCertificate()
    {
        using var cert = LocalNetworkHelper.CreateSelfSignedDevCertificate(["192.168.1.50"]);
        Assert.True(cert.HasPrivateKey);
        Assert.Contains("Mostra", cert.Subject);
    }
}
