using System.Net;
using System.Reflection;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.Json;
using PosCore.PrintAgent.Formatting;
using PosCore.PrintAgent.Models;
using PosCore.PrintAgent.Samples;
using PosCore.PrintAgent.Security;
using PosCore.PrintAgent.Sinks;

Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);

var builder = WebApplication.CreateBuilder(args);

// Configuración de red y listener HTTPS opcional para cámara en teléfonos LAN
var port = int.TryParse(Environment.GetEnvironmentVariable("PRINTER_PORT"), out var parsedPort) ? parsedPort : 9100;
var httpsPort = int.TryParse(Environment.GetEnvironmentVariable("SCANNER_HTTPS_PORT"), out var parsedHttpsPort) ? parsedHttpsPort : 9101;
var httpsEnabled = string.Equals(Environment.GetEnvironmentVariable("SCANNER_HTTPS_ENABLED"), "true", StringComparison.OrdinalIgnoreCase)
    || string.Equals(Environment.GetEnvironmentVariable("ENABLE_HTTPS"), "true", StringComparison.OrdinalIgnoreCase);
var bindLan = httpsEnabled
    || string.Equals(Environment.GetEnvironmentVariable("PRINTER_BIND_LAN"), "true", StringComparison.OrdinalIgnoreCase);
var hostEnv = Environment.GetEnvironmentVariable("PRINTER_HOST");
var httpHost = !string.IsNullOrWhiteSpace(hostEnv) ? hostEnv.Trim() : (bindLan ? "0.0.0.0" : "127.0.0.1");

var lanIps = LocalNetworkHelper.GetLanIpv4Addresses();
var certPfxPath = Environment.GetEnvironmentVariable("SCANNER_CERT_PFX");
var certPfxPassword = Environment.GetEnvironmentVariable("SCANNER_CERT_PASSWORD");

var configuredUrls = Environment.GetEnvironmentVariable("ASPNETCORE_URLS")
    ?? Environment.GetEnvironmentVariable("PRINT_AGENT_URLS");

if (!string.IsNullOrWhiteSpace(configuredUrls))
{
    builder.WebHost.UseUrls(configuredUrls);
}
else if (httpsEnabled)
{
    X509Certificate2 devCert = !string.IsNullOrWhiteSpace(certPfxPath) && File.Exists(certPfxPath)
        ? new X509Certificate2(certPfxPath, certPfxPassword)
        : LocalNetworkHelper.CreateSelfSignedDevCertificate(lanIps);

    builder.WebHost.ConfigureKestrel(options =>
    {
        var listenIp = httpHost == "0.0.0.0" ? IPAddress.Any : IPAddress.Parse(httpHost);
        options.Listen(listenIp, port);
        options.Listen(IPAddress.Any, httpsPort, listenOptions =>
        {
            listenOptions.UseHttps(devCert);
        });
    });
}
else
{
    builder.WebHost.UseUrls($"http://{httpHost}:{port}");
}

// Configuración por variables de entorno
var printerMode = (Environment.GetEnvironmentVariable("PRINTER_MODE") ?? "virtual").Trim().ToLowerInvariant();
var printerDevice = Environment.GetEnvironmentVariable("PRINTER_DEVICE")
    ?? Environment.GetEnvironmentVariable("POS_PRINTER_DEVICE");
var envColumnsRaw = Environment.GetEnvironmentVariable("PRINTER_COLUMNS");
int? envColumns = int.TryParse(envColumnsRaw, out var parsedCols) ? parsedCols : null;
var (initialProfile, _) = WidthProfiles.Resolve(
    Environment.GetEnvironmentVariable("PRINTER_PROFILE"),
    envColumns,
    WidthProfiles.Profile80mm);
var initialEncoding = EscPosBuilder.NormalizeEncodingName(Environment.GetEnvironmentVariable("PRINTER_ENCODING"));

// JSON en español / snake_case sin escape innecesario de tildes y eñes
builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower;
    options.SerializerOptions.Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping;
});

// CORS permisivo exclusivamente para localhost y rangos LAN privados (RFC 1918 / .local)
builder.Services.AddCors(options =>
{
    options.AddPolicy("LocalAndLan", policy =>
    {
        policy
            .SetIsOriginAllowed(IsAllowedLocalOrLanOrigin)
            .AllowAnyHeader()
            .AllowAnyMethod();
    });
});

// Inyección del estado y del Sink desacoplado (PRINTER_MODE=virtual|raw|fiscal)
builder.Services.AddSingleton(_ => new PrinterStateStore(initialProfile, initialEncoding));
builder.Services.AddSingleton<IPrinterSink>(sp =>
{
    var store = sp.GetRequiredService<PrinterStateStore>();
    return printerMode switch
    {
        "raw" => new RawSink(printerDevice, store),
        "fiscal" => new FiscalSink(printerDevice, store),
        _ => new VirtualSink(store),
    };
});

var app = builder.Build();

app.UseCors("LocalAndLan");
app.UseWebSockets(new WebSocketOptions
{
    KeepAliveInterval = TimeSpan.FromSeconds(25),
});

// =============================================================================
// Monitor de Impresora Virtual y Escáner embebidos (sin Node ni Vite)
// =============================================================================
app.MapGet("/", () => Results.Redirect("/monitor"));

app.MapGet("/monitor", () => ServeEmbeddedResource("PosCore.PrintAgent.wwwroot.monitor.html", "text/html; charset=utf-8"));
app.MapGet("/escaner", () => ServeEmbeddedResource("PosCore.PrintAgent.wwwroot.escaner.html", "text/html; charset=utf-8"));
app.MapGet("/vendor/html5-qrcode.min.js", () => ServeEmbeddedResource("PosCore.PrintAgent.wwwroot.vendor.html5-qrcode.min.js", "application/javascript; charset=utf-8", cacheSeconds: 86400));
app.MapGet("/vendor/qrcode.js", () => ServeEmbeddedResource("PosCore.PrintAgent.wwwroot.vendor.qrcode.js", "application/javascript; charset=utf-8", cacheSeconds: 86400));

// WebSocket en tiempo real para el monitor, el escáner virtual y Mostra
app.Map("/ws", async (HttpContext ctx, PrinterStateStore store, IPrinterSink sink) =>
{
    if (!ctx.WebSockets.IsWebSocketRequest)
    {
        ctx.Response.StatusCode = StatusCodes.Status400BadRequest;
        await ctx.Response.WriteAsJsonAsync(new ApiErrorResponse(
            Ok: false,
            Codigo: "WS_REQUIRED",
            Mensaje: "Esta ruta solo acepta conexiones WebSocket.",
            EstadoImpresora: store.HardwareState,
            Timestamp: DateTimeOffset.Now.ToString("O")));
        return;
    }

    using var ws = await ctx.WebSockets.AcceptWebSocketAsync();
    await store.RegisterWebSocketAsync(ws, sink, ctx.RequestAborted);
});

// =============================================================================
// Endpoints de Escáner (/api/escaner/*)
// =============================================================================
app.MapGet("/api/escaner/info", (PrinterStateStore store) =>
{
    var currentLanIps = LocalNetworkHelper.GetLanIpv4Addresses();
    var httpUrls = currentLanIps.Select(ip => $"http://{ip}:{port}/escaner").ToList();
    var httpsUrls = httpsEnabled
        ? currentLanIps.Select(ip => $"https://{ip}:{httpsPort}/escaner").ToList()
        : [];

    var preferredUrl = httpsUrls.FirstOrDefault()
        ?? httpUrls.FirstOrDefault()
        ?? $"http://127.0.0.1:{port}/escaner";

    return Results.Ok(new
    {
        ok = true,
        http_port = port,
        https_enabled = httpsEnabled,
        https_port = httpsPort,
        bind_lan = bindLan || httpHost == "0.0.0.0",
        local_url = $"http://127.0.0.1:{port}/escaner",
        preferred_lan_url = preferredUrl,
        lan_urls_http = httpUrls,
        lan_urls_https = httpsUrls,
        adb_command = $"adb reverse tcp:{port} tcp:{port}",
        lecturas_count = store.ScanHistoryCount,
        clientes_ws = store.ConnectedWebSocketClients,
    });
});

app.MapGet("/api/escaner/historial", (PrinterStateStore store) =>
{
    return Results.Ok(new
    {
        ok = true,
        limite = PrinterStateStore.MaxScanHistoryItems,
        items = store.GetScanHistory(),
    });
});

app.MapPost("/api/escaner/lectura", async (
    ScanReadRequest? req,
    PrinterStateStore store,
    CancellationToken ct) =>
{
    var code = req?.Codigo?.Trim() ?? string.Empty;
    if (string.IsNullOrEmpty(code))
    {
        return Results.Json(
            new ApiErrorResponse(
                Ok: false,
                Codigo: "CODIGO_REQUERIDO",
                Mensaje: "El campo 'codigo' es obligatorio y no puede estar vacío.",
                EstadoImpresora: store.HardwareState,
                Timestamp: DateTimeOffset.Now.ToString("O")),
            statusCode: StatusCodes.Status422UnprocessableEntity);
    }

    if (code.Length > 256)
    {
        return Results.Json(
            new ApiErrorResponse(
                Ok: false,
                Codigo: "CODIGO_DEMASIADO_LARGO",
                Mensaje: "El código no puede exceder 256 caracteres.",
                EstadoImpresora: store.HardwareState,
                Timestamp: DateTimeOffset.Now.ToString("O")),
            statusCode: StatusCodes.Status422UnprocessableEntity);
    }

    var record = new ScanEventRecord(
        Codigo: code,
        Formato: ScanFormats.Normalize(req?.Formato),
        Origen: ScanOrigins.Normalize(req?.Origen),
        Timestamp: DateTimeOffset.Now.ToString("O"));

    store.AddScan(record);

    await store.BroadcastAsync(new
    {
        tipo = "codigo_escaneado",
        codigo = record.Codigo,
        formato = record.Formato,
        origen = record.Origen,
        timestamp = record.Timestamp,
    }, ct);

    return Results.Ok(new
    {
        ok = true,
        codigo = record.Codigo,
        formato = record.Formato,
        origen = record.Origen,
        timestamp = record.Timestamp,
        clientes_notificados = store.ConnectedWebSocketClients,
    });
});

// =============================================================================
// Endpoints principales de impresión (/api/*)
// =============================================================================
app.MapGet("/api/estado", (PrinterStateStore store, IPrinterSink sink) =>
{
    return Results.Ok(store.BuildStatus(sink));
});

app.MapGet("/api/historial", (PrinterStateStore store) =>
{
    return Results.Ok(new
    {
        ok = true,
        limite = PrinterStateStore.MaxHistoryItems,
        items = store.GetHistory(),
    });
});

app.MapPost("/api/imprimir", async (
    PrintRequestEnvelope request,
    PrinterStateStore store,
    IPrinterSink sink,
    CancellationToken ct) =>
{
    return await HandlePrintAsync(request, store, sink, ct);
});

app.MapPost("/api/prueba", async (
    SamplePrintRequest? req,
    PrinterStateStore store,
    IPrinterSink sink,
    CancellationToken ct) =>
{
    var (profile, _) = WidthProfiles.Resolve(req?.PerfilAncho, req?.Columnas, store.ActiveProfile);
    var sample = SampleTickets.Build(req?.Tipo, profile, req?.AbrirCajon ?? false);
    return await HandlePrintAsync(sample, store, sink, ct);
});

app.MapPost("/api/cajon", async (
    PrinterStateStore store,
    IPrinterSink sink,
    CancellationToken ct) =>
{
    var pulseBytes = EscPosBuilder.BuildDrawerPulse();
    var result = await sink.SendDrawerPulseAsync(pulseBytes, ct);
    if (!result.Ok)
    {
        return Results.Json(
            new ApiErrorResponse(
                Ok: false,
                Codigo: result.ErrorCode ?? "ERROR_CAJON",
                Mensaje: result.ErrorMessage ?? "No se pudo enviar el pulso de apertura de cajón.",
                EstadoImpresora: store.HardwareState,
                Timestamp: DateTimeOffset.Now.ToString("O")),
            statusCode: StatusCodes.Status503ServiceUnavailable);
    }

    return Results.Ok(new
    {
        ok = true,
        cajon_abierto = true,
        drawer_pulse_sent = true,
        modo_sink = sink.Mode,
        bytes_hex = Convert.ToHexString(pulseBytes),
        timestamp = DateTimeOffset.Now.ToString("O"),
    });
});

// =============================================================================
// Endpoints opcionales para máquina fiscal TFHKA / Bixolon (SNAT/2018/0141, FIS-05)
// =============================================================================
app.MapPost("/api/fiscal/reporte-x", async (PrinterStateStore store, IPrinterSink sink, CancellationToken ct) =>
{
    if (sink is not FiscalSink fiscalSink)
    {
        return Results.Json(
            new ApiErrorResponse(
                Ok: false,
                Codigo: "FISCAL_SINK_INACTIVE",
                Mensaje: "Active PRINTER_MODE=fiscal para emitir Reporte X en máquina fiscal.",
                EstadoImpresora: store.HardwareState,
                Timestamp: DateTimeOffset.Now.ToString("O")),
            statusCode: StatusCodes.Status409Conflict);
    }

    var result = await fiscalSink.SendReportXAsync(ct);
    return result.Ok
        ? Results.Ok(new { ok = true, reporte = "X", comando = TfhkaProtocol.CommandReportX, timestamp = DateTimeOffset.Now.ToString("O") })
        : Results.Json(
            new ApiErrorResponse(false, result.ErrorCode ?? "FISCAL_ERROR", result.ErrorMessage ?? "Error emitiendo Reporte X.", store.HardwareState, DateTimeOffset.Now.ToString("O")),
            statusCode: StatusCodes.Status503ServiceUnavailable);
});

app.MapPost("/api/fiscal/reporte-z", async (PrinterStateStore store, IPrinterSink sink, CancellationToken ct) =>
{
    if (sink is not FiscalSink fiscalSink)
    {
        return Results.Json(
            new ApiErrorResponse(
                Ok: false,
                Codigo: "FISCAL_SINK_INACTIVE",
                Mensaje: "Active PRINTER_MODE=fiscal para emitir Reporte Z (cierre fiscal diario).",
                EstadoImpresora: store.HardwareState,
                Timestamp: DateTimeOffset.Now.ToString("O")),
            statusCode: StatusCodes.Status409Conflict);
    }

    var result = await fiscalSink.SendReportZAsync(ct);
    return result.Ok
        ? Results.Ok(new { ok = true, reporte = "Z", comando = TfhkaProtocol.CommandReportZ, timestamp = DateTimeOffset.Now.ToString("O") })
        : Results.Json(
            new ApiErrorResponse(false, result.ErrorCode ?? "FISCAL_ERROR", result.ErrorMessage ?? "Error emitiendo Reporte Z.", store.HardwareState, DateTimeOffset.Now.ToString("O")),
            statusCode: StatusCodes.Status503ServiceUnavailable);
});

app.MapPost("/api/fiscal/recuperar", async (PrinterStateStore store, IPrinterSink sink, CancellationToken ct) =>
{
    if (sink is not FiscalSink fiscalSink)
    {
        return Results.Json(
            new ApiErrorResponse(
                Ok: false,
                Codigo: "FISCAL_SINK_INACTIVE",
                Mensaje: "Active PRINTER_MODE=fiscal para ejecutar recuperación de máquina fiscal.",
                EstadoImpresora: store.HardwareState,
                Timestamp: DateTimeOffset.Now.ToString("O")),
            statusCode: StatusCodes.Status409Conflict);
    }

    var result = await fiscalSink.RecoverHardwareAsync(ct);
    return result.Ok
        ? Results.Ok(new { ok = true, recuperado = true, comando = TfhkaProtocol.CommandCancelDocument, timestamp = DateTimeOffset.Now.ToString("O") })
        : Results.Json(
            new ApiErrorResponse(false, result.ErrorCode ?? "FISCAL_ERROR", result.ErrorMessage ?? "Error en recuperación fiscal.", store.HardwareState, DateTimeOffset.Now.ToString("O")),
            statusCode: StatusCodes.Status503ServiceUnavailable);
});

app.MapPost("/api/simulador/estado", async (
    SimulatorStateRequest req,
    PrinterStateStore store,
    IPrinterSink sink,
    CancellationToken ct) =>
{
    if (!store.TryUpdateState(req.Estado, req.PerfilAncho, req.Columnas, req.Codificacion, out var error))
    {
        return Results.Json(
            new ApiErrorResponse(
                Ok: false,
                Codigo: "ESTADO_INVALIDO",
                Mensaje: error ?? "Parámetros de simulación inválidos.",
                EstadoImpresora: store.HardwareState,
                Timestamp: DateTimeOffset.Now.ToString("O")),
            statusCode: StatusCodes.Status422UnprocessableEntity);
    }

    var snapshot = store.BuildStatus(sink);
    await store.BroadcastAsync(new
    {
        tipo = "estado",
        estado = snapshot,
    }, ct);

    return Results.Ok(snapshot);
});

// =============================================================================
// Alias de compatibilidad con frontend/src/shared/printing/printAdapter.ts (server.php)
// =============================================================================
app.MapGet("/health", (PrinterStateStore store, IPrinterSink sink) =>
{
    var status = store.BuildStatus(sink);
    var payload = new
    {
        ok = status.Ok,
        agent = status.Agente,
        mode = "agente_escpos",
        sink = status.ModoSink,
        state = status.Estado,
        columns = status.Columnas,
        profile = status.PerfilAncho,
    };

    return status.Ok
        ? Results.Ok(payload)
        : Results.Json(payload, statusCode: StatusCodes.Status503ServiceUnavailable);
});

app.MapPost("/print", async (
    PrintRequestEnvelope request,
    PrinterStateStore store,
    IPrinterSink sink,
    CancellationToken ct) =>
{
    return await HandlePrintAsync(request, store, sink, ct);
});

app.MapPost("/drawer/open", async (
    PrinterStateStore store,
    IPrinterSink sink,
    CancellationToken ct) =>
{
    var pulseBytes = EscPosBuilder.BuildDrawerPulse();
    var result = await sink.SendDrawerPulseAsync(pulseBytes, ct);
    if (!result.Ok)
    {
        return Results.Json(
            new ApiErrorResponse(
                Ok: false,
                Codigo: result.ErrorCode ?? "ERROR_CAJON",
                Mensaje: result.ErrorMessage ?? "No se pudo abrir el cajón.",
                EstadoImpresora: store.HardwareState,
                Timestamp: DateTimeOffset.Now.ToString("O")),
            statusCode: StatusCodes.Status503ServiceUnavailable);
    }

    return Results.Ok(new
    {
        ok = true,
        drawer_pulse_sent = true,
        cajon_abierto = true,
    });
});

app.Run();

static IResult ServeEmbeddedResource(string resourceName, string contentType, int cacheSeconds = 0)
{
    var assembly = Assembly.GetExecutingAssembly();
    using var stream = assembly.GetManifestResourceStream(resourceName);
    if (stream is null)
    {
        return Results.Problem($"Recurso embebido '{resourceName}' no encontrado.", statusCode: 500);
    }

    using var ms = new MemoryStream();
    stream.CopyTo(ms);
    return Results.Bytes(ms.ToArray(), contentType);
}

static async Task<IResult> HandlePrintAsync(
    PrintRequestEnvelope? request,
    PrinterStateStore store,
    IPrinterSink sink,
    CancellationToken ct)
{
    if (request is null)
    {
        return Results.Json(
            new ApiErrorResponse(
                Ok: false,
                Codigo: "PAYLOAD_REQUERIDO",
                Mensaje: "Se requiere un cuerpo JSON válido para imprimir.",
                EstadoImpresora: store.HardwareState,
                Timestamp: DateTimeOffset.Now.ToString("O")),
            statusCode: StatusCodes.Status422UnprocessableEntity);
    }

    var resolvedDoc = request.ResolvePayload();
    var tipo = resolvedDoc.ResolveDocumentType();
    if (tipo is not ("ticket_venta" or "corte_parcial" or "cierre_caja"))
    {
        return Results.Json(
            new ApiErrorResponse(
                Ok: false,
                Codigo: "TIPO_DOCUMENTO_NO_SOPORTADO",
                Mensaje: $"Tipo de documento '{tipo}' no soportado. Use ticket_venta, corte_parcial o cierre_caja.",
                EstadoImpresora: store.HardwareState,
                Timestamp: DateTimeOffset.Now.ToString("O")),
            statusCode: StatusCodes.Status422UnprocessableEntity);
    }

    // Verificar estado de hardware antes de despachar
    if (store.HardwareState != PrinterStates.Lista)
    {
        var (code, message) = PrinterStates.DescribeFault(store.HardwareState);
        return Results.Json(
            new ApiErrorResponse(
                Ok: false,
                Codigo: code,
                Mensaje: message,
                EstadoImpresora: store.HardwareState,
                Timestamp: DateTimeOffset.Now.ToString("O")),
            statusCode: StatusCodes.Status503ServiceUnavailable);
    }

    var formatted = ThermalFormatter.Format(request, store.ActiveProfile);
    var encodingName = EscPosBuilder.NormalizeEncodingName(
        resolvedDoc.Codificacion ?? request.Codificacion ?? store.EncodingName);
    var openDrawer = resolvedDoc.AbrirCajon || request.AbrirCajon;
    var cutPaper = resolvedDoc.CortarPapel && request.CortarPapel;

    var escPosBytes = EscPosBuilder.Build(formatted, encodingName, openDrawer, cutPaper);
    var job = new PrintSinkJob(
        Tipo: formatted.Tipo,
        NumeroDocumento: formatted.NumeroDocumento,
        PerfilAncho: formatted.PerfilAncho,
        Columnas: formatted.Columnas,
        Codificacion: encodingName,
        EscPosBytes: escPosBytes);

    var sinkResult = await sink.SendJobAsync(job, ct);
    if (!sinkResult.Ok)
    {
        return Results.Json(
            new ApiErrorResponse(
                Ok: false,
                Codigo: sinkResult.ErrorCode ?? "ERROR_IMPRESION",
                Mensaje: sinkResult.ErrorMessage ?? "Fallo al enviar trabajo a la impresora.",
                EstadoImpresora: store.HardwareState,
                Timestamp: DateTimeOffset.Now.ToString("O")),
            statusCode: StatusCodes.Status503ServiceUnavailable);
    }

    return Results.Ok(new
    {
        ok = true,
        id = sinkResult.JobRecord?.Id,
        modo_sink = sink.Mode,
        tipo = formatted.Tipo,
        numero_documento = formatted.NumeroDocumento,
        perfil_ancho = formatted.PerfilAncho,
        columnas = formatted.Columnas,
        codificacion = encodingName,
        bytes_longitud = escPosBytes.Length,
        corte_enviado = sinkResult.PaperCut,
        cajon_abierto = sinkResult.DrawerOpened,
        tiene_desborde = sinkResult.JobRecord?.TieneDesborde ?? false,
        spooled = true,
        preview_length = formatted.PlainText.Length,
    });
}

static bool IsAllowedLocalOrLanOrigin(string origin)
{
    if (string.IsNullOrWhiteSpace(origin))
    {
        return false;
    }

    if (!Uri.TryCreate(origin, UriKind.Absolute, out var uri))
    {
        return false;
    }

    if (uri.Scheme is not ("http" or "https"))
    {
        return false;
    }

    var host = uri.Host.Trim('[', ']');
    if (host.Equals("localhost", StringComparison.OrdinalIgnoreCase) ||
        host.EndsWith(".local", StringComparison.OrdinalIgnoreCase))
    {
        return true;
    }

    if (!IPAddress.TryParse(host, out var ip))
    {
        return false;
    }

    if (IPAddress.IsLoopback(ip))
    {
        return true;
    }

    // Permitir rangos LAN privados IPv4 (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16) y link-local
    if (ip.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork)
    {
        var b = ip.GetAddressBytes();
        return b[0] == 10
            || (b[0] == 172 && b[1] is >= 16 and <= 31)
            || (b[0] == 192 && b[1] == 168)
            || (b[0] == 169 && b[1] == 254);
    }

    return ip.IsIPv6LinkLocal || ip.IsIPv6SiteLocal;
}
