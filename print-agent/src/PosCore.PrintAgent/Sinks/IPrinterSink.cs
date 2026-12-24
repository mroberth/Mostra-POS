using PosCore.PrintAgent.Models;

namespace PosCore.PrintAgent.Sinks;

public sealed record PrintSinkJob(
    string Tipo,
    string NumeroDocumento,
    string PerfilAncho,
    int Columnas,
    string Codificacion,
    byte[] EscPosBytes
);

/// <summary>
/// Interfaz desacoplada de salida de impresión (Sink Pattern).
/// Permite intercambiar entre VirtualSink (simulador WebSocket),
/// RawSink (POS-58/80 ESC/POS por USB/Serial/TCP/Spooler) y futuros
/// sinks fiscales homologados SENIAT (Bixolon / The Factory HKA TFHKA).
/// </summary>
public interface IPrinterSink
{
    string Mode { get; }
    string? TargetDescription { get; }
    Task<SinkResult> SendJobAsync(PrintSinkJob job, CancellationToken ct = default);
    Task<SinkResult> SendDrawerPulseAsync(byte[] pulseBytes, CancellationToken ct = default);
}
