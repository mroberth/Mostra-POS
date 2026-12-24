using PosCore.PrintAgent.Formatting;
using PosCore.PrintAgent.Models;

namespace PosCore.PrintAgent.Sinks;

/// <summary>
/// Implementación virtual del Sink de impresión:
/// 1) Verifica el estado simulado de la impresora (lista / sin_papel / tapa_abierta / desconectada).
/// 2) Decodifica los bytes ESC/POS reales (no usa atajos ni el texto original).
/// 3) Registra el trabajo en el historial (máx. 20) y lo transmite vía WebSocket junto con eventos de hardware.
/// </summary>
public sealed class VirtualSink : IPrinterSink
{
    private readonly PrinterStateStore _store;

    public VirtualSink(PrinterStateStore store)
    {
        _store = store;
    }

    public string Mode => "virtual";
    public string? TargetDescription => "Monitor WebSocket (/monitor)";

    public async Task<SinkResult> SendJobAsync(PrintSinkJob job, CancellationToken ct = default)
    {
        var state = _store.HardwareState;
        if (state != PrinterStates.Lista)
        {
            var (code, msg) = PrinterStates.DescribeFault(state);
            return new SinkResult(Ok: false, ErrorCode: code, ErrorMessage: msg);
        }

        // Decodificación real desde los bytes ESC/POS generados
        var decoded = EscPosDecoder.Decode(job.EscPosBytes, job.Columnas, job.Codificacion);
        var hex = EscPosDecoder.ToHexDump(job.EscPosBytes);

        var record = new PrintJobRecord(
            Id: _store.NextJobId(),
            Tipo: job.Tipo,
            NumeroDocumento: job.NumeroDocumento,
            PerfilAncho: job.PerfilAncho,
            Columnas: job.Columnas,
            Codificacion: decoded.Codificacion,
            Timestamp: DateTimeOffset.Now.ToString("yyyy-MM-dd HH:mm:ss"),
            BytesLongitud: job.EscPosBytes.Length,
            Hex: hex,
            TextoPlano: decoded.TextoPlano,
            Lineas: decoded.Lineas,
            TieneDesborde: decoded.TieneDesborde,
            Eventos: decoded.Eventos);

        _store.AddHistory(record);

        await _store.BroadcastAsync(new
        {
            tipo = "ticket",
            ticket = record,
        }, ct);

        var drawerOpened = false;
        var paperCut = false;
        foreach (var ev in decoded.Eventos)
        {
            if (ev.Tipo == "cajon_abierto") drawerOpened = true;
            if (ev.Tipo == "corte") paperCut = true;

            await _store.BroadcastAsync(new
            {
                tipo = "evento_hardware",
                evento = ev,
                job_id = record.Id,
            }, ct);
        }

        return new SinkResult(
            Ok: true,
            JobRecord: record,
            DrawerOpened: drawerOpened,
            PaperCut: paperCut);
    }

    public async Task<SinkResult> SendDrawerPulseAsync(byte[] pulseBytes, CancellationToken ct = default)
    {
        var state = _store.HardwareState;
        if (state == PrinterStates.Desconectada)
        {
            var (code, msg) = PrinterStates.DescribeFault(state);
            return new SinkResult(Ok: false, ErrorCode: code, ErrorMessage: msg);
        }

        var decoded = EscPosDecoder.Decode(pulseBytes, _store.ActiveColumns, _store.EncodingName);
        var drawerEvent = decoded.Eventos.FirstOrDefault(e => e.Tipo == "cajon_abierto")
            ?? new HardwareEventRecord(
                "cajon_abierto",
                "Pulso RJ11 enviado (simulado)",
                DateTimeOffset.Now.ToString("yyyy-MM-dd HH:mm:ss"));

        await _store.BroadcastAsync(new
        {
            tipo = "evento_hardware",
            evento = drawerEvent,
        }, ct);

        return new SinkResult(Ok: true, DrawerOpened: true);
    }
}
