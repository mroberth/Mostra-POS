using System.Text.Json.Serialization;

namespace PosCore.PrintAgent.Models;

public static class PrinterStates
{
    public const string Lista = "lista";
    public const string SinPapel = "sin_papel";
    public const string TapaAbierta = "tapa_abierta";
    public const string Desconectada = "desconectada";

    public static readonly HashSet<string> Valid = new(StringComparer.OrdinalIgnoreCase)
    {
        Lista,
        SinPapel,
        TapaAbierta,
        Desconectada,
    };

    public static (string Code, string Message) DescribeFault(string state) => state switch
    {
        SinPapel => ("SIN_PAPEL", "La impresora no tiene papel térmico. Reemplace el rollo y reintente."),
        TapaAbierta => ("TAPA_ABIERTA", "La tapa de la impresora está abierta. Ciérrela para continuar."),
        Desconectada => ("IMPRESORA_DESCONECTADA", "La impresora está desconectada o no responde."),
        _ => ("ERROR_IMPRESORA", "La impresora no está disponible para imprimir."),
    };
}

public static class WidthProfiles
{
    public const string Profile80mm = "80mm_42col";
    public const string Profile58mm = "58mm_32col";
    public const int Columns80mm = 42;
    public const int Columns58mm = 32;

    public static (string Profile, int Columns) Resolve(string? profile, int? columns, string fallbackProfile)
    {
        if (columns is 32)
        {
            return (Profile58mm, Columns58mm);
        }

        if (columns is 42)
        {
            return (Profile80mm, Columns80mm);
        }

        if (!string.IsNullOrWhiteSpace(profile))
        {
            var normalized = profile.Trim().ToLowerInvariant();
            if (normalized is Profile58mm or "58mm" or "58" or "32" or "32col")
            {
                return (Profile58mm, Columns58mm);
            }

            if (normalized is Profile80mm or "80mm" or "80" or "42" or "42col")
            {
                return (Profile80mm, Columns80mm);
            }
        }

        return fallbackProfile == Profile58mm
            ? (Profile58mm, Columns58mm)
            : (Profile80mm, Columns80mm);
    }
}

public enum ThermalAlign
{
    Left = 0,
    Center = 1,
    Right = 2,
}

public sealed record FormattedLine(
    string Text,
    ThermalAlign Align = ThermalAlign.Left,
    bool Bold = false,
    bool DoubleWidth = false,
    bool DoubleHeight = false
);

public sealed record FormattedDocument(
    string Tipo,
    string NumeroDocumento,
    string PerfilAncho,
    int Columnas,
    List<FormattedLine> Lines,
    string PlainText
);

public sealed record DecodedLine(
    [property: JsonPropertyName("texto")] string Texto,
    [property: JsonPropertyName("alineacion")] string Alineacion,
    [property: JsonPropertyName("negrita")] bool Negrita,
    [property: JsonPropertyName("doble_ancho")] bool DobleAncho,
    [property: JsonPropertyName("doble_alto")] bool DobleAlto,
    [property: JsonPropertyName("columnas_visuales")] int ColumnasVisuales,
    [property: JsonPropertyName("excede_limite")] bool ExcedeLimite
);

public sealed record HardwareEventRecord(
    [property: JsonPropertyName("tipo")] string Tipo,
    [property: JsonPropertyName("detalle")] string Detalle,
    [property: JsonPropertyName("timestamp")] string Timestamp
);

public sealed record PrintJobRecord(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("tipo")] string Tipo,
    [property: JsonPropertyName("numero_documento")] string NumeroDocumento,
    [property: JsonPropertyName("perfil_ancho")] string PerfilAncho,
    [property: JsonPropertyName("columnas")] int Columnas,
    [property: JsonPropertyName("codificacion")] string Codificacion,
    [property: JsonPropertyName("timestamp")] string Timestamp,
    [property: JsonPropertyName("bytes_longitud")] int BytesLongitud,
    [property: JsonPropertyName("hex")] string Hex,
    [property: JsonPropertyName("texto_plano")] string TextoPlano,
    [property: JsonPropertyName("lineas")] List<DecodedLine> Lineas,
    [property: JsonPropertyName("tiene_desborde")] bool TieneDesborde,
    [property: JsonPropertyName("eventos")] List<HardwareEventRecord> Eventos
);

public sealed record AgentStatusSnapshot(
    [property: JsonPropertyName("ok")] bool Ok,
    [property: JsonPropertyName("agente")] string Agente,
    [property: JsonPropertyName("version")] string Version,
    [property: JsonPropertyName("modo_sink")] string ModoSink,
    [property: JsonPropertyName("estado")] string Estado,
    [property: JsonPropertyName("perfil_ancho")] string PerfilAncho,
    [property: JsonPropertyName("columnas")] int Columnas,
    [property: JsonPropertyName("codificacion")] string Codificacion,
    [property: JsonPropertyName("destino_raw")] string? DestinoRaw,
    [property: JsonPropertyName("clientes_ws")] int ClientesWs,
    [property: JsonPropertyName("historial_count")] int HistorialCount,
    [property: JsonPropertyName("timestamp")] string Timestamp
);

public sealed record SinkResult(
    bool Ok,
    string? ErrorCode = null,
    string? ErrorMessage = null,
    PrintJobRecord? JobRecord = null,
    bool DrawerOpened = false,
    bool PaperCut = false
);
