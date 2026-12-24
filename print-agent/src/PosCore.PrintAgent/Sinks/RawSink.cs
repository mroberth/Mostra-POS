using System.Net.Sockets;
using System.Runtime.InteropServices;
using PosCore.PrintAgent.Models;

namespace PosCore.PrintAgent.Sinks;

/// <summary>
/// Implementación física (raw) del Sink para impresoras térmicas ESC/POS (POS-58 / POS-80C).
/// Soporta:
/// - Dispositivo local / puerto serial / USB: ej. /dev/usb/lp0, /dev/ttyUSB0, COM3, \\.\COM3
/// - Socket TCP directo (Ethernet/LAN): ej. tcp://192.168.1.50:9100
/// - Spooler de impresión de Windows (winspool.drv): ej. spooler:POS-80C
/// </summary>
public sealed class RawSink : IPrinterSink
{
    private readonly string? _deviceTarget;
    private readonly PrinterStateStore _store;

    public RawSink(string? deviceTarget, PrinterStateStore store)
    {
        _deviceTarget = string.IsNullOrWhiteSpace(deviceTarget) ? null : deviceTarget.Trim();
        _store = store;
    }

    public string Mode => "raw";
    public string? TargetDescription => _deviceTarget ?? "(no configurado — defina PRINTER_DEVICE)";

    public async Task<SinkResult> SendJobAsync(PrintSinkJob job, CancellationToken ct = default)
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
                ErrorCode: "RAW_TARGET_MISSING",
                ErrorMessage: "PRINTER_MODE=raw requiere PRINTER_DEVICE (ej. /dev/usb/lp0, COM3, tcp://192.168.1.50:9100 o spooler:POS-80C).");
        }

        try
        {
            await WriteBytesAsync(_deviceTarget, job.EscPosBytes, ct);
            return new SinkResult(
                Ok: true,
                DrawerOpened: job.EscPosBytes.AsSpan().IndexOf((ReadOnlySpan<byte>)[0x1B, 0x70]) >= 0,
                PaperCut: job.EscPosBytes.AsSpan().IndexOf((ReadOnlySpan<byte>)[0x1D, 0x56]) >= 0);
        }
        catch (Exception ex)
        {
            return new SinkResult(
                Ok: false,
                ErrorCode: "RAW_WRITE_FAILED",
                ErrorMessage: $"No se pudo escribir en '{_deviceTarget}': {ex.Message}");
        }
    }

    public async Task<SinkResult> SendDrawerPulseAsync(byte[] pulseBytes, CancellationToken ct = default)
    {
        if (_store.HardwareState == PrinterStates.Desconectada)
        {
            var (code, msg) = PrinterStates.DescribeFault(PrinterStates.Desconectada);
            return new SinkResult(Ok: false, ErrorCode: code, ErrorMessage: msg);
        }

        if (_deviceTarget is null)
        {
            return new SinkResult(
                Ok: false,
                ErrorCode: "RAW_TARGET_MISSING",
                ErrorMessage: "PRINTER_MODE=raw requiere PRINTER_DEVICE para enviar el pulso del cajón.");
        }

        try
        {
            await WriteBytesAsync(_deviceTarget, pulseBytes, ct);
            return new SinkResult(Ok: true, DrawerOpened: true);
        }
        catch (Exception ex)
        {
            return new SinkResult(
                Ok: false,
                ErrorCode: "RAW_WRITE_FAILED",
                ErrorMessage: $"Error al abrir cajón en '{_deviceTarget}': {ex.Message}");
        }
    }

    private static async Task WriteBytesAsync(string target, byte[] bytes, CancellationToken ct)
    {
        // 1) Impresora Ethernet RAW TCP (tcp://host:port)
        if (target.StartsWith("tcp://", StringComparison.OrdinalIgnoreCase))
        {
            var uri = new Uri(target);
            var port = uri.Port > 0 ? uri.Port : 9100;
            using var client = new TcpClient();
            await client.ConnectAsync(uri.Host, port, ct);
            await using var stream = client.GetStream();
            await stream.WriteAsync(bytes, ct);
            await stream.FlushAsync(ct);
            return;
        }

        // 2) Spooler de Windows (spooler:Nombre de Impresora)
        if (target.StartsWith("spooler:", StringComparison.OrdinalIgnoreCase))
        {
            var printerName = target["spooler:".Length..].Trim();
            if (!OperatingSystem.IsWindows())
            {
                throw new PlatformNotSupportedException("El modo spooler: solo está disponible en Windows. En Linux use /dev/usb/lp0 o tcp://ip:9100.");
            }

            WindowsRawPrinterHelper.SendBytesToPrinter(printerName, bytes, "Mostra Ticket");
            return;
        }

        // 3) Dispositivo serial/USB directo o archivo (/dev/usb/lp0, /dev/ttyUSB0, COM3, \\.\COM3)
        await using var fs = new FileStream(
            target,
            FileMode.OpenOrCreate,
            FileAccess.Write,
            FileShare.ReadWrite,
            bufferSize: 4096,
            useAsync: true);
        await fs.WriteAsync(bytes, ct);
        await fs.FlushAsync(ct);
    }
}

/// <summary>
/// Acceso directo al Print Spooler de Windows (winspool.drv) para envío RAW sin drivers de renderizado gráfico.
/// </summary>
internal static class WindowsRawPrinterHelper
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private sealed class DocInfoW
    {
        [MarshalAs(UnmanagedType.LPWStr)]
        public string? pDocName;

        [MarshalAs(UnmanagedType.LPWStr)]
        public string? pOutputFile;

        [MarshalAs(UnmanagedType.LPWStr)]
        public string? pDataType;
    }

    [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool OpenPrinter(string szPrinter, out nint hPrinter, nint pd);

    [DllImport("winspool.drv", EntryPoint = "ClosePrinter", SetLastError = true)]
    private static extern bool ClosePrinter(nint hPrinter);

    [DllImport("winspool.drv", EntryPoint = "StartDocPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern int StartDocPrinter(nint hPrinter, int level, [In] DocInfoW di);

    [DllImport("winspool.drv", EntryPoint = "EndDocPrinter", SetLastError = true)]
    private static extern bool EndDocPrinter(nint hPrinter);

    [DllImport("winspool.drv", EntryPoint = "StartPagePrinter", SetLastError = true)]
    private static extern bool StartPagePrinter(nint hPrinter);

    [DllImport("winspool.drv", EntryPoint = "EndPagePrinter", SetLastError = true)]
    private static extern bool EndPagePrinter(nint hPrinter);

    [DllImport("winspool.drv", EntryPoint = "WritePrinter", SetLastError = true)]
    private static extern bool WritePrinter(nint hPrinter, byte[] pBytes, int dwCount, out int dwWritten);

    public static void SendBytesToPrinter(string printerName, byte[] data, string documentName)
    {
        if (!OpenPrinter(printerName, out var hPrinter, nint.Zero))
        {
            throw new IOException($"No se pudo abrir la impresora de Windows '{printerName}' (error {Marshal.GetLastWin32Error()}).");
        }

        try
        {
            var docInfo = new DocInfoW
            {
                pDocName = documentName,
                pDataType = "RAW",
            };

            if (StartDocPrinter(hPrinter, 1, docInfo) == 0)
            {
                throw new IOException($"StartDocPrinter falló (error {Marshal.GetLastWin32Error()}).");
            }

            try
            {
                if (!StartPagePrinter(hPrinter))
                {
                    throw new IOException($"StartPagePrinter falló (error {Marshal.GetLastWin32Error()}).");
                }

                try
                {
                    if (!WritePrinter(hPrinter, data, data.Length, out var written) || written != data.Length)
                    {
                        throw new IOException($"WritePrinter falló (error {Marshal.GetLastWin32Error()}).");
                    }
                }
                finally
                {
                    EndPagePrinter(hPrinter);
                }
            }
            finally
            {
                EndDocPrinter(hPrinter);
            }
        }
        finally
        {
            ClosePrinter(hPrinter);
        }
    }
}
