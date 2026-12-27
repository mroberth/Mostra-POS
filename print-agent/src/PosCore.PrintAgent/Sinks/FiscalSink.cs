using System.Net.Sockets;
using System.Text;
using PosCore.PrintAgent.Models;

namespace PosCore.PrintAgent.Sinks;

/// <summary>
/// Entramado binario oficial de comandos para maquinas fiscales TFHKA / Bixolon (Providencia SNAT/2018/0141):
/// Trama: [STX 0x02] + [comando ASCII/CP858] + [ETX 0x03] + [LRC = XOR desde byte 1 hasta ETX inclusive].
/// </summary>
public static class TfhkaProtocol
{
    public const byte Stx = 0x02;
    public const byte Etx = 0x03;
    public const byte Ack = 0x06;
    public const byte Nak = 0x15;

    public const string CommandReportX = "I0X";
    public const string CommandReportZ = "I0Z";
    public const string CommandCancelDocument = "7";
    public const string CommandOpenDrawer = "0";
    public const string CommandReadStatus = "S1";

    public static byte[] BuildFrame(string command)
    {
        var payload = Encoding.ASCII.GetBytes(command);
        var frame = new byte[payload.Length + 3];
        frame[0] = Stx;
        Array.Copy(payload, 0, frame, 1, payload.Length);
        frame[payload.Length + 1] = Etx;

        byte lrc = 0x00;
        for (var i = 1; i <= payload.Length + 1; i++)
        {
            lrc ^= frame[i];
        }

        frame[payload.Length + 2] = lrc;
        return frame;
    }

    public static bool VerifyFrameLrc(ReadOnlySpan<byte> frame)
    {
        if (frame.Length < 4 || frame[0] != Stx || frame[^2] != Etx)
        {
            return false;
        }

        byte lrc = 0x00;
        for (var i = 1; i < frame.Length - 1; i++)
        {
            lrc ^= frame[i];
        }

        return lrc == frame[^1];
    }
}

/// <summary>
/// Sink opcional para impresoras fiscales SENIAT (TFHKA / Bixolon bajo SNAT/2018/0141, FIS-05).
/// Soporta puerto serial/USB directo (COMx / /dev/ttyUSB0), puente TCP y modo simulado ("sim:tfhka")
/// para pruebas de Reporte X, Reporte Z y recuperacion ante fallos de hardware.
/// </summary>
public sealed class FiscalSink : IPrinterSink
{
    private readonly string? _deviceTarget;
    private readonly PrinterStateStore _store;

    public FiscalSink(string? deviceTarget, PrinterStateStore store)
    {
        _deviceTarget = string.IsNullOrWhiteSpace(deviceTarget) ? null : deviceTarget.Trim();
        _store = store;
    }

    public string Mode => "fiscal";
    public string? TargetDescription => _deviceTarget ?? "(no configurado — defina PRINTER_DEVICE=COMx o sim:tfhka)";

    public async Task<SinkResult> SendJobAsync(PrintSinkJob job, CancellationToken ct = default)
    {
        var fault = CheckHardwareReady();
        if (fault is not null)
        {
            return fault;
        }

        var frame = TfhkaProtocol.BuildFrame($"800{job.NumeroDocumento}");
        return await DispatchFiscalFrameAsync(frame, "documento_fiscal", ct);
    }

    public async Task<SinkResult> SendDrawerPulseAsync(byte[] pulseBytes, CancellationToken ct = default)
    {
        var fault = CheckHardwareReady();
        if (fault is not null)
        {
            return fault;
        }

        var frame = TfhkaProtocol.BuildFrame(TfhkaProtocol.CommandOpenDrawer);
        var res = await DispatchFiscalFrameAsync(frame, "cajon_fiscal", ct);
        return res.Ok ? res with { DrawerOpened = true } : res;
    }

    public async Task<SinkResult> SendReportXAsync(CancellationToken ct = default)
    {
        var fault = CheckHardwareReady();
        if (fault is not null)
        {
            return fault;
        }

        var frame = TfhkaProtocol.BuildFrame(TfhkaProtocol.CommandReportX);
        return await DispatchFiscalFrameAsync(frame, "reporte_x", ct);
    }

    public async Task<SinkResult> SendReportZAsync(CancellationToken ct = default)
    {
        var fault = CheckHardwareReady();
        if (fault is not null)
        {
            return fault;
        }

        var frame = TfhkaProtocol.BuildFrame(TfhkaProtocol.CommandReportZ);
        return await DispatchFiscalFrameAsync(frame, "reporte_z", ct);
    }

    public async Task<SinkResult> RecoverHardwareAsync(CancellationToken ct = default)
    {
        var frame = TfhkaProtocol.BuildFrame(TfhkaProtocol.CommandCancelDocument);
        return await DispatchFiscalFrameAsync(frame, "recuperacion_fiscal", ct);
    }

    private SinkResult? CheckHardwareReady()
    {
        var state = _store.HardwareState;
        if (state != PrinterStates.Lista)
        {
            var (code, msg) = PrinterStates.DescribeFault(state);
            return new SinkResult(Ok: false, ErrorCode: code, ErrorMessage: msg);
        }

        if (_deviceTarget is null)
        {
            return new SinkResult(
                Ok: false,
                ErrorCode: "FISCAL_TARGET_MISSING",
                ErrorMessage: "PRINTER_MODE=fiscal requiere PRINTER_DEVICE (ej. COM3, /dev/ttyUSB0, tcp://ip:port o sim:tfhka).");
        }

        return null;
    }

    private async Task<SinkResult> DispatchFiscalFrameAsync(byte[] frame, string operation, CancellationToken ct)
    {
        if (_deviceTarget is null)
        {
            return new SinkResult(Ok: false, ErrorCode: "FISCAL_TARGET_MISSING", ErrorMessage: "Destino fiscal no configurado.");
        }

        if (_deviceTarget.StartsWith("sim:", StringComparison.OrdinalIgnoreCase))
        {
            return new SinkResult(Ok: true, PaperCut: true);
        }

        try
        {
            if (_deviceTarget.StartsWith("tcp://", StringComparison.OrdinalIgnoreCase))
            {
                var uri = new Uri(_deviceTarget);
                var port = uri.Port > 0 ? uri.Port : 9100;
                using var client = new TcpClient();
                await client.ConnectAsync(uri.Host, port, ct);
                await using var stream = client.GetStream();
                await stream.WriteAsync(frame, ct);
                await stream.FlushAsync(ct);
                return new SinkResult(Ok: true, PaperCut: true);
            }

            await using var fs = new FileStream(
                _deviceTarget,
                FileMode.OpenOrCreate,
                FileAccess.Write,
                FileShare.ReadWrite,
                bufferSize: 256,
                useAsync: true);
            await fs.WriteAsync(frame, ct);
            await fs.FlushAsync(ct);
            return new SinkResult(Ok: true, PaperCut: true);
        }
        catch (Exception ex)
        {
            return new SinkResult(
                Ok: false,
                ErrorCode: "FISCAL_HARDWARE_ERROR",
                ErrorMessage: $"Error en {operation} hacia '{_deviceTarget}': {ex.Message}");
        }
    }
}
