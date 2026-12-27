using System.Text.Json;
using System.Text.Json.Serialization;

namespace PosCore.PrintAgent.Models;

public sealed class PrintRequestEnvelope
{
    [JsonPropertyName("tipo")]
    public string? Tipo { get; set; }

    [JsonPropertyName("perfil_ancho")]
    public string? PerfilAncho { get; set; }

    [JsonPropertyName("columnas")]
    public int? Columnas { get; set; }

    [JsonPropertyName("codificacion")]
    public string? Codificacion { get; set; }

    [JsonPropertyName("abrir_cajon")]
    public bool AbrirCajon { get; set; }

    [JsonPropertyName("cortar_papel")]
    public bool CortarPapel { get; set; } = true;

    [JsonPropertyName("numero_venta")]
    public string? NumeroVenta { get; set; }

    [JsonPropertyName("numero_documento")]
    public string? NumeroDocumento { get; set; }

    [JsonPropertyName("estado_fiscal")]
    public string? EstadoFiscal { get; set; }

    [JsonPropertyName("numero_factura_fiscal")]
    public string? NumeroFacturaFiscal { get; set; }

    [JsonPropertyName("fecha_emision")]
    public string? FechaEmision { get; set; }

    [JsonPropertyName("fecha_apertura")]
    public string? FechaApertura { get; set; }

    [JsonPropertyName("fecha_cierre")]
    public string? FechaCierre { get; set; }

    [JsonPropertyName("terminal_codigo")]
    public string? TerminalCodigo { get; set; }

    [JsonPropertyName("cajero_nombre")]
    public string? CajeroNombre { get; set; }

    [JsonPropertyName("sesion_caja_id")]
    public JsonElement? SesionCajaId { get; set; }

    [JsonPropertyName("comercio")]
    public MerchantInfo? Comercio { get; set; }

    [JsonPropertyName("cliente")]
    public CustomerInfo? Cliente { get; set; }

    [JsonPropertyName("tasa_bcv")]
    public JsonElement? TasaBcv { get; set; }

    [JsonPropertyName("tasa_cierre_bcv")]
    public JsonElement? TasaCierreBcv { get; set; }

    [JsonPropertyName("items")]
    public List<ReceiptItem>? Items { get; set; }

    [JsonPropertyName("desglose_iva")]
    public List<VatBreakdownItem>? DesgloseIva { get; set; }

    [JsonPropertyName("totales")]
    public ReceiptTotals? Totales { get; set; }

    [JsonPropertyName("pagos")]
    public List<ReceiptPayment>? Pagos { get; set; }

    [JsonPropertyName("resumen_ventas")]
    public SalesSummary? ResumenVentas { get; set; }

    [JsonPropertyName("totales_ves")]
    public CurrencyCloseTotals? TotalesVes { get; set; }

    [JsonPropertyName("totales_usd")]
    public CurrencyCloseTotals? TotalesUsd { get; set; }

    [JsonPropertyName("efectivo_contado_ves")]
    public JsonElement? EfectivoContadoVes { get; set; }

    [JsonPropertyName("efectivo_contado_usd")]
    public JsonElement? EfectivoContadoUsd { get; set; }

    [JsonPropertyName("diferencia_ves")]
    public JsonElement? DiferenciaVes { get; set; }

    [JsonPropertyName("diferencia_usd")]
    public JsonElement? DiferenciaUsd { get; set; }

    [JsonPropertyName("flujo_por_metodo")]
    public List<PaymentFlowRow>? FlujoPorMetodo { get; set; }

    [JsonPropertyName("notas_cierre")]
    public string? NotasCierre { get; set; }

    [JsonPropertyName("observaciones")]
    public string? Observaciones { get; set; }

    /// <summary>
    /// Soporte de compatibilidad para el contrato previo de printAdapter.ts ({ mode, document }).
    /// </summary>
    [JsonPropertyName("document")]
    public PrintRequestEnvelope? Document { get; set; }

    [JsonPropertyName("mode")]
    public string? Mode { get; set; }

    public PrintRequestEnvelope ResolvePayload()
    {
        return Document ?? this;
    }

    public string ResolveDocumentType()
    {
        if (!string.IsNullOrWhiteSpace(Tipo))
        {
            return Tipo.Trim().ToLowerInvariant();
        }

        if (EfectivoContadoVes is not null || DiferenciaVes is not null || !string.IsNullOrWhiteSpace(FechaCierre))
        {
            return "cierre_caja";
        }

        if (TotalesVes is not null || TotalesUsd is not null || ResumenVentas is not null)
        {
            return "corte_parcial";
        }

        return "ticket_venta";
    }
}

public sealed class MerchantInfo
{
    [JsonPropertyName("nombre")]
    public string? Nombre { get; set; }

    [JsonPropertyName("rif")]
    public string? Rif { get; set; }

    [JsonPropertyName("direccion")]
    public string? Direccion { get; set; }

    [JsonPropertyName("telefono")]
    public string? Telefono { get; set; }

    [JsonPropertyName("pie_ticket")]
    public string? PieTicket { get; set; }
}

public sealed class CustomerInfo
{
    [JsonPropertyName("documento")]
    public string? Documento { get; set; }

    [JsonPropertyName("nombre")]
    public string? Nombre { get; set; }
}

public sealed class ReceiptItem
{
    [JsonPropertyName("sku")]
    public string? Sku { get; set; }

    [JsonPropertyName("nombre")]
    public string? Nombre { get; set; }

    [JsonPropertyName("cantidad")]
    public JsonElement? Cantidad { get; set; }

    [JsonPropertyName("precio_unitario_ves")]
    public JsonElement? PrecioUnitarioVes { get; set; }

    [JsonPropertyName("precio_unitario_usd")]
    public JsonElement? PrecioUnitarioUsd { get; set; }

    [JsonPropertyName("total_linea_ves")]
    public JsonElement? TotalLineaVes { get; set; }

    [JsonPropertyName("total_linea_usd")]
    public JsonElement? TotalLineaUsd { get; set; }

    [JsonPropertyName("exento")]
    public bool Exento { get; set; }
}

public sealed class VatBreakdownItem
{
    [JsonPropertyName("tasa")]
    public JsonElement? Tasa { get; set; }

    [JsonPropertyName("base_ves")]
    public JsonElement? BaseVes { get; set; }

    [JsonPropertyName("impuesto_ves")]
    public JsonElement? ImpuestoVes { get; set; }

    [JsonPropertyName("exento")]
    public bool Exento { get; set; }
}

public sealed class ReceiptTotals
{
    [JsonPropertyName("subtotal_ves")]
    public JsonElement? SubtotalVes { get; set; }

    [JsonPropertyName("descuento_ves")]
    public JsonElement? DescuentoVes { get; set; }

    [JsonPropertyName("impuesto_iva_ves")]
    public JsonElement? ImpuestoIvaVes { get; set; }

    [JsonPropertyName("base_igtf_ves")]
    public JsonElement? BaseIgtfVes { get; set; }

    [JsonPropertyName("tasa_igtf")]
    public JsonElement? TasaIgtf { get; set; }

    [JsonPropertyName("igtf_ves")]
    public JsonElement? IgtfVes { get; set; }

    [JsonPropertyName("total_ves")]
    public JsonElement? TotalVes { get; set; }

    [JsonPropertyName("total_usd")]
    public JsonElement? TotalUsd { get; set; }
}

public sealed class ReceiptPayment
{
    [JsonPropertyName("tipo_operacion")]
    public string? TipoOperacion { get; set; }

    [JsonPropertyName("metodo_pago")]
    public string? MetodoPago { get; set; }

    [JsonPropertyName("moneda")]
    public string? Moneda { get; set; }

    [JsonPropertyName("monto")]
    public JsonElement? Monto { get; set; }

    [JsonPropertyName("referencia")]
    public string? Referencia { get; set; }

    [JsonPropertyName("banco_codigo")]
    public string? BancoCodigo { get; set; }

    [JsonPropertyName("dato_pagador")]
    public string? DatoPagador { get; set; }
}

public sealed class SalesSummary
{
    [JsonPropertyName("cantidad_ventas")]
    public int? CantidadVentas { get; set; }

    [JsonPropertyName("ventas_completadas")]
    public int? VentasCompletadas { get; set; }

    [JsonPropertyName("ventas_anuladas")]
    public int? VentasAnuladas { get; set; }

    [JsonPropertyName("total_ventas_ves")]
    public JsonElement? TotalVentasVes { get; set; }

    [JsonPropertyName("total_ventas_usd")]
    public JsonElement? TotalVentasUsd { get; set; }
}

public sealed class CurrencyCloseTotals
{
    [JsonPropertyName("efectivo_inicial")]
    public JsonElement? EfectivoInicial { get; set; }

    [JsonPropertyName("ventas_efectivo_entradas")]
    public JsonElement? VentasEfectivoEntradas { get; set; }

    [JsonPropertyName("ventas_efectivo_salidas")]
    public JsonElement? VentasEfectivoSalidas { get; set; }

    [JsonPropertyName("ventas_efectivo_neto")]
    public JsonElement? VentasEfectivoNeto { get; set; }

    [JsonPropertyName("ingresos_manuales")]
    public JsonElement? IngresosManuales { get; set; }

    [JsonPropertyName("egresos_manuales")]
    public JsonElement? EgresosManuales { get; set; }

    [JsonPropertyName("otros_metodos_neto")]
    public JsonElement? OtrosMetodosNeto { get; set; }

    [JsonPropertyName("efectivo_esperado")]
    public JsonElement? EfectivoEsperado { get; set; }

    [JsonPropertyName("efectivo_contado")]
    public JsonElement? EfectivoContado { get; set; }

    [JsonPropertyName("diferencia")]
    public JsonElement? Diferencia { get; set; }

    [JsonPropertyName("total_neto_moneda")]
    public JsonElement? TotalNetoMoneda { get; set; }
}

public sealed class PaymentFlowRow
{
    [JsonPropertyName("moneda")]
    public string? Moneda { get; set; }

    [JsonPropertyName("metodo_pago")]
    public string? MetodoPago { get; set; }

    [JsonPropertyName("total_entradas")]
    public JsonElement? TotalEntradas { get; set; }

    [JsonPropertyName("total_salidas")]
    public JsonElement? TotalSalidas { get; set; }

    [JsonPropertyName("monto_neto")]
    public JsonElement? MontoNeto { get; set; }
}

public sealed class SimulatorStateRequest
{
    [JsonPropertyName("estado")]
    public string? Estado { get; set; }

    [JsonPropertyName("perfil_ancho")]
    public string? PerfilAncho { get; set; }

    [JsonPropertyName("columnas")]
    public int? Columnas { get; set; }

    [JsonPropertyName("codificacion")]
    public string? Codificacion { get; set; }
}

public sealed class SamplePrintRequest
{
    [JsonPropertyName("tipo")]
    public string? Tipo { get; set; }

    [JsonPropertyName("perfil_ancho")]
    public string? PerfilAncho { get; set; }

    [JsonPropertyName("columnas")]
    public int? Columnas { get; set; }

    [JsonPropertyName("abrir_cajon")]
    public bool AbrirCajon { get; set; }
}

public sealed record ApiErrorResponse(
    [property: JsonPropertyName("ok")] bool Ok,
    [property: JsonPropertyName("codigo")] string Codigo,
    [property: JsonPropertyName("mensaje")] string Mensaje,
    [property: JsonPropertyName("estado_impresora")] string EstadoImpresora,
    [property: JsonPropertyName("timestamp")] string Timestamp
);

public static class ScanFormats
{
    public const string Ean13 = "EAN_13";
    public const string Ean8 = "EAN_8";
    public const string UpcA = "UPC_A";
    public const string Code128 = "CODE_128";
    public const string QrCode = "QR_CODE";
    public const string Manual = "MANUAL";

    public static string Normalize(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return Manual;
        return raw.Trim().ToUpperInvariant().Replace('-', '_') switch
        {
            "EAN_13" or "EAN13" => Ean13,
            "EAN_8" or "EAN8" => Ean8,
            "UPC_A" or "UPCA" => UpcA,
            "CODE_128" or "CODE128" => Code128,
            "QR_CODE" or "QRCODE" or "QR" => QrCode,
            "MANUAL" => Manual,
            _ => raw.Trim().ToUpperInvariant(),
        };
    }
}

public static class ScanOrigins
{
    public const string Webcam = "webcam";
    public const string Movil = "movil";
    public const string Manual = "manual";

    public static string Normalize(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return Manual;
        return raw.Trim().ToLowerInvariant() switch
        {
            "webcam" or "camara" or "pc" => Webcam,
            "movil" or "mobile" or "telefono" or "phone" => Movil,
            _ => Manual,
        };
    }
}

public sealed class ScanReadRequest
{
    [JsonPropertyName("codigo")]
    public string? Codigo { get; set; }

    [JsonPropertyName("formato")]
    public string? Formato { get; set; }

    [JsonPropertyName("origen")]
    public string? Origen { get; set; }
}

public sealed record ScanEventRecord(
    [property: JsonPropertyName("codigo")] string Codigo,
    [property: JsonPropertyName("formato")] string Formato,
    [property: JsonPropertyName("origen")] string Origen,
    [property: JsonPropertyName("timestamp")] string Timestamp
);
