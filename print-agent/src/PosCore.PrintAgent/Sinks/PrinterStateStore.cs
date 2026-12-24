using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using PosCore.PrintAgent.Formatting;
using PosCore.PrintAgent.Models;

namespace PosCore.PrintAgent.Sinks;

/// <summary>
/// Almacén observable en memoria del estado de la impresora virtual,
/// historial circular de los últimos 20 tickets y clientes WebSocket conectados.
/// </summary>
public sealed class PrinterStateStore
{
    public const int MaxHistoryItems = 20;
    public const int MaxScanHistoryItems = 30;

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower,
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    private readonly object _lock = new();
    private readonly LinkedList<PrintJobRecord> _history = new();
    private readonly LinkedList<ScanEventRecord> _scanHistory = new();
    private readonly ConcurrentDictionary<string, WebSocket> _clients = new();

    private string _hardwareState = PrinterStates.Lista;
    private string _activeProfile;
    private string _encoding;
    private int _sequence;

    public PrinterStateStore(string initialProfile = WidthProfiles.Profile80mm, string initialEncoding = "cp858")
    {
        var (resolvedProfile, _) = WidthProfiles.Resolve(initialProfile, null, WidthProfiles.Profile80mm);
        _activeProfile = resolvedProfile;
        _encoding = EscPosBuilder.NormalizeEncodingName(initialEncoding);
    }

    public string HardwareState
    {
        get { lock (_lock) return _hardwareState; }
    }

    public string ActiveProfile
    {
        get { lock (_lock) return _activeProfile; }
    }

    public int ActiveColumns => ActiveProfile == WidthProfiles.Profile58mm
        ? WidthProfiles.Columns58mm
        : WidthProfiles.Columns80mm;

    public string EncodingName
    {
        get { lock (_lock) return _encoding; }
    }

    public int ConnectedWebSocketClients => _clients.Count;

    public int HistoryCount
    {
        get { lock (_lock) return _history.Count; }
    }

    public string NextJobId()
    {
        var next = Interlocked.Increment(ref _sequence);
        return $"JOB-{DateTimeOffset.Now:HHmmss}-{next:D4}";
    }

    public bool TryUpdateState(
        string? newHardwareState,
        string? newProfile,
        int? newColumns,
        string? newEncoding,
        out string? error)
    {
        error = null;

        lock (_lock)
        {
            if (!string.IsNullOrWhiteSpace(newHardwareState))
            {
                var normalizedState = newHardwareState.Trim().ToLowerInvariant();
                if (!PrinterStates.Valid.Contains(normalizedState))
                {
                    error = "Estado inválido. Use: lista, sin_papel, tapa_abierta o desconectada.";
                    return false;
                }
                _hardwareState = normalizedState;
            }

            if (newColumns.HasValue && newColumns.Value is not (32 or 42))
            {
                error = "Columnas inválidas. Use 42 (80mm) o 32 (58mm).";
                return false;
            }

            if (!string.IsNullOrWhiteSpace(newProfile) || newColumns.HasValue)
            {
                var (resolved, _) = WidthProfiles.Resolve(newProfile, newColumns, _activeProfile);
                _activeProfile = resolved;
            }

            if (!string.IsNullOrWhiteSpace(newEncoding))
            {
                _encoding = EscPosBuilder.NormalizeEncodingName(newEncoding);
            }
        }

        return true;
    }

    public void AddHistory(PrintJobRecord record)
    {
        lock (_lock)
        {
            _history.AddFirst(record);
            while (_history.Count > MaxHistoryItems)
            {
                _history.RemoveLast();
            }
        }
    }

    public List<PrintJobRecord> GetHistory()
    {
        lock (_lock)
        {
            return _history.ToList();
        }
    }

    public int ScanHistoryCount
    {
        get { lock (_lock) return _scanHistory.Count; }
    }

    public void AddScan(ScanEventRecord scan)
    {
        lock (_lock)
        {
            _scanHistory.AddFirst(scan);
            while (_scanHistory.Count > MaxScanHistoryItems)
            {
                _scanHistory.RemoveLast();
            }
        }
    }

    public List<ScanEventRecord> GetScanHistory()
    {
        lock (_lock)
        {
            return _scanHistory.ToList();
        }
    }

    public AgentStatusSnapshot BuildStatus(IPrinterSink sink)
    {
        lock (_lock)
        {
            var cols = _activeProfile == WidthProfiles.Profile58mm
                ? WidthProfiles.Columns58mm
                : WidthProfiles.Columns80mm;

            return new AgentStatusSnapshot(
                Ok: _hardwareState == PrinterStates.Lista,
                Agente: "mostra-print-agent",
                Version: "1.0.0",
                ModoSink: sink.Mode,
                Estado: _hardwareState,
                PerfilAncho: _activeProfile,
                Columnas: cols,
                Codificacion: _encoding,
                DestinoRaw: sink.TargetDescription,
                ClientesWs: _clients.Count,
                HistorialCount: _history.Count,
                Timestamp: DateTimeOffset.Now.ToString("O"));
        }
    }

    public async Task RegisterWebSocketAsync(WebSocket socket, IPrinterSink sink, CancellationToken ct)
    {
        var id = Guid.NewGuid().ToString("N");
        _clients[id] = socket;

        try
        {
            // Enviar estado inicial e historial al conectarse
            await SendJsonToSocketAsync(socket, new
            {
                tipo = "init",
                estado = BuildStatus(sink),
                historial = GetHistory(),
            }, ct);

            var buffer = new byte[1024];
            while (socket.State == WebSocketState.Open && !ct.IsCancellationRequested)
            {
                var result = await socket.ReceiveAsync(buffer, ct);
                if (result.MessageType == WebSocketMessageType.Close)
                {
                    break;
                }
            }
        }
        catch (WebSocketException)
        {
            // Desconexión normal del navegador
        }
        catch (OperationCanceledException)
        {
            // Apagado del host
        }
        finally
        {
            _clients.TryRemove(id, out _);
            if (socket.State == WebSocketState.Open || socket.State == WebSocketState.CloseReceived)
            {
                try
                {
                    await socket.CloseAsync(WebSocketCloseStatus.NormalClosure, "Cerrado", CancellationToken.None);
                }
                catch
                {
                    // Ignorar errores al cerrar socket ya caído
                }
            }
        }
    }

    public Task BroadcastAsync(object payload, CancellationToken ct = default)
    {
        if (_clients.IsEmpty)
        {
            return Task.CompletedTask;
        }

        var json = JsonSerializer.Serialize(payload, JsonOptions);
        var bytes = Encoding.UTF8.GetBytes(json);
        var segment = new ArraySegment<byte>(bytes);

        var tasks = new List<Task>(_clients.Count);
        foreach (var (id, ws) in _clients)
        {
            if (ws.State != WebSocketState.Open)
            {
                _clients.TryRemove(id, out _);
                continue;
            }

            tasks.Add(SendSafeAsync(id, ws, segment, ct));
        }

        return Task.WhenAll(tasks);
    }

    private async Task SendSafeAsync(string id, WebSocket ws, ArraySegment<byte> segment, CancellationToken ct)
    {
        try
        {
            await ws.SendAsync(segment, WebSocketMessageType.Text, endOfMessage: true, ct);
        }
        catch
        {
            _clients.TryRemove(id, out _);
        }
    }

    private static Task SendJsonToSocketAsync(WebSocket ws, object payload, CancellationToken ct)
    {
        var json = JsonSerializer.Serialize(payload, JsonOptions);
        var bytes = Encoding.UTF8.GetBytes(json);
        return ws.SendAsync(new ArraySegment<byte>(bytes), WebSocketMessageType.Text, endOfMessage: true, ct);
    }
}
