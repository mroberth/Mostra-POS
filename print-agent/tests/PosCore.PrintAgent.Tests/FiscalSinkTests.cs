using PosCore.PrintAgent.Models;
using PosCore.PrintAgent.Sinks;
using Xunit;

namespace PosCore.PrintAgent.Tests;

public sealed class FiscalSinkTests
{
    [Fact]
    public void BuildFrame_WrapsStxEtxAndValidLrcChecksum()
    {
        var frame = TfhkaProtocol.BuildFrame(TfhkaProtocol.CommandReportX);

        Assert.Equal(TfhkaProtocol.Stx, frame[0]);
        Assert.Equal(TfhkaProtocol.Etx, frame[^2]);
        Assert.True(TfhkaProtocol.VerifyFrameLrc(frame));
    }

    [Fact]
    public void VerifyFrameLrc_DetectsCorruptedByte()
    {
        var frame = TfhkaProtocol.BuildFrame(TfhkaProtocol.CommandReportZ);
        frame[^1] ^= 0xFF;

        Assert.False(TfhkaProtocol.VerifyFrameLrc(frame));
    }

    [Fact]
    public async Task FiscalSink_SimulatedMode_ExecutesReportsAndRecovery()
    {
        var store = new PrinterStateStore(WidthProfiles.Profile80mm, "cp858");
        var sink = new FiscalSink("sim:tfhka", store);

        Assert.Equal("fiscal", sink.Mode);

        var repX = await sink.SendReportXAsync();
        var repZ = await sink.SendReportZAsync();
        var recover = await sink.RecoverHardwareAsync();

        Assert.True(repX.Ok);
        Assert.True(repZ.Ok);
        Assert.True(recover.Ok);
    }

    [Fact]
    public async Task FiscalSink_RejectsWhenPaperOut()
    {
        var store = new PrinterStateStore(WidthProfiles.Profile80mm, "cp858");
        store.TryUpdateState(PrinterStates.SinPapel, null, null, null, out _);
        var sink = new FiscalSink("sim:tfhka", store);

        var repX = await sink.SendReportXAsync();

        Assert.False(repX.Ok);
        Assert.Equal("SIN_PAPEL", repX.ErrorCode);
    }
}
