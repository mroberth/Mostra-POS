using System.Text.Json;
using PosCore.PrintAgent.Formatting;
using PosCore.PrintAgent.Models;
using Xunit;

namespace PosCore.PrintAgent.Tests;

public sealed class ThermalFormatterTests
{
    private static PrintRequestEnvelope Parse(string json) =>
        JsonSerializer.Deserialize<PrintRequestEnvelope>(json)!;

    [Fact]
    public void TicketVenta_42Cols_NeverTruncatesHugeVesAndUsdAmounts_AndWrapsDescriptions()
    {
        var req = Parse("""
        {
          "tipo": "ticket_venta",
          "perfil_ancho": "80mm_42col",
          "numero_venta": "V-00009991",
          "fecha_emision": "2026-12-23 11:30:00",
          "tasa_bcv": "948.4600",
          "comercio": {
            "nombre": "Comercializadora El Ávila C.A.",
            "rif": "J-40123456-7",
            "direccion": "Av. Principal de Barquisimeto, Estado Lara",
            "pie_ticket": "¡Gracias por su compra, señor(a)!"
          },
          "cliente": {
            "documento": "V-18456123",
            "nombre": "José Ángel Niño Rodríguez"
          },
          "items": [
            {
              "sku": "IND-900",
              "nombre": "Generador Eléctrico Trifásico Industrial de Alta Capacidad para Comercio",
              "cantidad": "2.000",
              "precio_unitario_ves": "617283945.50",
              "total_linea_ves": "1234567891.00",
              "exento": false
            }
          ],
          "totales": {
            "subtotal_ves": "1234567891.00",
            "descuento_ves": "0.00",
            "impuesto_iva_ves": "197530862.56",
            "igtf_ves": "42962962.61",
            "total_ves": "1475061716.17",
            "total_usd": "1555217.63"
          },
          "pagos": [
            {
              "tipo_operacion": "pago",
              "metodo_pago": "pago_movil",
              "moneda": "VES",
              "monto": "1475061716.17",
              "referencia": "PM998877665544332211"
            }
          ]
        }
        """);

        var doc = ThermalFormatter.Format(req);

        Assert.Equal(42, doc.Columnas);
        Assert.Equal("80mm_42col", doc.PerfilAncho);

        // Ningún dígito truncado en montos superiores a 999.999.999,99 Bs
        Assert.Contains("Bs. 1.234.567.891,00", doc.PlainText);
        Assert.Contains("Bs. 197.530.862,56", doc.PlainText);
        Assert.Contains("Bs. 42.962.962,61", doc.PlainText);
        Assert.Contains("Bs. 1.475.061.716,17", doc.PlainText);
        Assert.Contains("$1,555,217.63", doc.PlainText);

        // Descripción larga y caracteres españoles preservados
        Assert.Contains("Generador Eléctrico Trifásico Industrial", doc.PlainText);
        Assert.Contains("José Ángel Niño Rodríguez", doc.PlainText);

        // Todas las líneas caben dentro de las 42 columnas estrictas
        foreach (var line in doc.Lines)
        {
            Assert.True(
                line.Text.Length <= 42,
                $"La línea excede 42 columnas ({line.Text.Length}): '{line.Text}'");
        }
    }

    [Fact]
    public void TicketVenta_32Cols_NeverTruncatesHugeAmounts_AndWrapsLongLabels()
    {
        var req = Parse("""
        {
          "tipo": "ticket_venta",
          "perfil_ancho": "58mm_32col",
          "numero_venta": "V-00005801",
          "fecha_emision": "2026-12-23 12:00:00",
          "tasa_bcv": "948.4600",
          "comercio": {
            "nombre": "Panadería La Montaña Ñuñoa",
            "rif": "J-30112233-4"
          },
          "items": [
            {
              "sku": "EQ-01",
              "nombre": "Maquinaria Industrial Española de Panificación Automática",
              "cantidad": "1",
              "precio_unitario_ves": "99999999999.99",
              "total_linea_ves": "99999999999.99",
              "exento": false
            }
          ],
          "totales": {
            "subtotal_ves": "99999999999.99",
            "impuesto_iva_ves": "15999999999.99",
            "total_ves": "115999999999.98",
            "total_usd": "122303523.61"
          },
          "pagos": [
            {
              "tipo_operacion": "pago",
              "metodo_pago": "pago_movil",
              "moneda": "VES",
              "monto": "115999999999.98",
              "referencia": "REF1234567890"
            }
          ]
        }
        """);

        var doc = ThermalFormatter.Format(req);

        Assert.Equal(32, doc.Columnas);
        Assert.Equal("58mm_32col", doc.PerfilAncho);

        // Ningún dígito truncado incluso en 32 columnas con casi 116 mil millones de Bs.
        Assert.Contains("Bs. 99.999.999.999,99", doc.PlainText);
        Assert.Contains("Bs. 15.999.999.999,99", doc.PlainText);
        Assert.Contains("Bs. 115.999.999.999,98", doc.PlainText);
        Assert.Contains("$122,303,523.61", doc.PlainText);

        // Caracteres españoles intactos
        Assert.Contains("Panadería La Montaña Ñuñoa", doc.PlainText);
        Assert.Contains("Española", doc.PlainText);

        foreach (var line in doc.Lines)
        {
            Assert.True(
                line.Text.Length <= 32,
                $"La línea excede 32 columnas ({line.Text.Length}): '{line.Text}'");
        }
    }

    [Fact]
    public void CierreCaja_KeepsVesAndUsdStrictlySeparated()
    {
        var req = Parse("""
        {
          "tipo": "cierre_caja",
          "perfil_ancho": "80mm_42col",
          "numero_documento": "CIERRE-0099",
          "sesion_caja_id": 99,
          "terminal_codigo": "CAJA-01",
          "cajero_nombre": "María Peña",
          "fecha_apertura": "2026-12-23 08:00:00",
          "fecha_cierre": "2026-12-23 20:00:00",
          "tasa_cierre_bcv": "948.4600",
          "resumen_ventas": {
            "ventas_completadas": 35,
            "ventas_anuladas": 1
          },
          "totales_ves": {
            "efectivo_inicial": "10000.00",
            "ventas_efectivo_entradas": "2500000.00",
            "ventas_efectivo_salidas": "50000.00",
            "ventas_efectivo_neto": "2450000.00",
            "ingresos_manuales": "0.00",
            "egresos_manuales": "100000.00",
            "otros_metodos_neto": "1000000000.50",
            "efectivo_esperado": "2360000.00",
            "total_neto_moneda": "1002450000.50"
          },
          "efectivo_contado_ves": "2359500.00",
          "diferencia_ves": "-500.00",
          "totales_usd": {
            "efectivo_inicial": "50.00",
            "ventas_efectivo_entradas": "400.00",
            "ventas_efectivo_salidas": "20.00",
            "ventas_efectivo_neto": "380.00",
            "ingresos_manuales": "0.00",
            "egresos_manuales": "0.00",
            "otros_metodos_neto": "125.00",
            "efectivo_esperado": "430.00",
            "total_neto_moneda": "505.00"
          },
          "efectivo_contado_usd": "430.00",
          "diferencia_usd": "0.00",
          "notas_cierre": "Cuadre final sin novedad en dólares."
        }
        """);

        var doc = ThermalFormatter.Format(req);
        var text = doc.PlainText;

        var vesSectionIdx = text.IndexOf("TOTALES EN BOLÍVARES (VES)", StringComparison.Ordinal);
        var usdSectionIdx = text.IndexOf("TOTALES EN DÓLARES (USD)", StringComparison.Ordinal);

        Assert.True(vesSectionIdx >= 0, "Falta la sección de totales en Bolívares.");
        Assert.True(usdSectionIdx > vesSectionIdx, "La sección USD debe aparecer separada después de VES.");

        var vesSection = text.Substring(vesSectionIdx, usdSectionIdx - vesSectionIdx);
        var usdSection = text[usdSectionIdx..];

        // VES contiene únicamente montos Bs.
        Assert.Contains("Bs. 2.360.000,00", vesSection);
        Assert.Contains("Bs. 2.359.500,00", vesSection);
        Assert.Contains("-Bs. 500,00", vesSection);
        Assert.Contains("Bs. 1.002.450.000,50", vesSection);
        Assert.DoesNotContain("$", vesSection);

        // USD contiene únicamente montos $
        Assert.Contains("$430.00", usdSection);
        Assert.Contains("$0.00", usdSection);
        Assert.Contains("$505.00", usdSection);
        Assert.DoesNotContain("Bs.", usdSection);
    }

    [Fact]
    public void CorteParcial_32Cols_RendersBothCurrenciesWithoutOverflowOrTruncation()
    {
        var req = Parse("""
        {
          "tipo": "corte_parcial",
          "perfil_ancho": "58mm_32col",
          "numero_documento": "CORTE-0011",
          "sesion_caja_id": 11,
          "totales_ves": {
            "efectivo_inicial": "0.00",
            "ventas_efectivo_neto": "999999999.99",
            "efectivo_esperado": "999999999.99",
            "total_neto_moneda": "1999999999.99"
          },
          "totales_usd": {
            "efectivo_inicial": "10.00",
            "ventas_efectivo_neto": "150.25",
            "efectivo_esperado": "160.25",
            "total_neto_moneda": "210.25"
          }
        }
        """);

        var doc = ThermalFormatter.Format(req);

        Assert.Contains("CORTE PARCIAL (X)", doc.PlainText);
        Assert.Contains("Bs. 999.999.999,99", doc.PlainText);
        Assert.Contains("Bs. 1.999.999.999,99", doc.PlainText);
        Assert.Contains("$160.25", doc.PlainText);

        foreach (var line in doc.Lines)
        {
            Assert.True(line.Text.Length <= 32, $"Excede 32 cols: '{line.Text}'");
        }
    }

    [Fact]
    public void TicketVenta_ShowsNonFiscalNoticeVatBreakdownIgtfBaseAndBankInfo()
    {
        var req = Parse("""
        {
          "tipo": "ticket_venta",
          "estado_fiscal": "ninguno",
          "perfil_ancho": "80mm_42col",
          "numero_venta": "V-00000042",
          "fecha_emision": "2026-12-25 21:30:15",
          "tasa_bcv": "50.0000",
          "comercio": { "nombre": "Bodegón Lara C.A.", "rif": "J-50000001-2" },
          "desglose_iva": [
            { "tasa": "0.0000", "base_ves": "50.00", "impuesto_ves": "0.00", "exento": true },
            { "tasa": "8.0000", "base_ves": "25.00", "impuesto_ves": "2.00", "exento": false },
            { "tasa": "16.0000", "base_ves": "100.00", "impuesto_ves": "16.00", "exento": false }
          ],
          "totales": {
            "subtotal_ves": "175.00",
            "impuesto_iva_ves": "18.00",
            "base_igtf_ves": "100.00",
            "tasa_igtf": "3.00",
            "igtf_ves": "3.00",
            "total_ves": "196.00",
            "total_usd": "3.92"
          },
          "pagos": [
            {
              "tipo_operacion": "pago",
              "metodo_pago": "pago_movil",
              "moneda": "VES",
              "monto": "96.00",
              "referencia": "123456",
              "banco_codigo": "0102",
              "dato_pagador": "0412-5550199"
            }
          ]
        }
        """);

        var doc = ThermalFormatter.Format(req);

        Assert.Contains("DOCUMENTO NO FISCAL", doc.PlainText);
        Assert.Contains("Fecha/Hora:", doc.PlainText);
        Assert.Contains("Exento (E):", doc.PlainText);
        Assert.Contains("BI (8%):", doc.PlainText);
        Assert.Contains("IVA (8%):", doc.PlainText);
        Assert.Contains("BI (16%):", doc.PlainText);
        Assert.Contains("IVA (16%):", doc.PlainText);
        Assert.Contains("Base IGTF:", doc.PlainText);
        Assert.Contains("IGTF (3%):", doc.PlainText);
        Assert.Contains("[0102] #123456", doc.PlainText);
        Assert.Contains("Pagador: 0412-5550199", doc.PlainText);

        foreach (var line in doc.Lines)
        {
            Assert.True(line.Text.Length <= 42, $"Excede 42 cols: '{line.Text}'");
        }
    }

    [Fact]
    public void TicketVenta_FiscalPrinted_OmitsNonFiscalNotice()
    {
        var req = Parse("""
        {
          "tipo": "ticket_venta",
          "estado_fiscal": "impresa",
          "numero_factura_fiscal": "00001234",
          "numero_venta": "V-00000043",
          "fecha_emision": "2026-12-25 21:35:00",
          "tasa_bcv": "50.0000",
          "totales": {
            "subtotal_ves": "50.00",
            "impuesto_iva_ves": "0.00",
            "total_ves": "50.00",
            "total_usd": "1.00"
          }
        }
        """);

        var doc = ThermalFormatter.Format(req);

        Assert.DoesNotContain("DOCUMENTO NO FISCAL", doc.PlainText);
        Assert.Contains("Fact. Fiscal:", doc.PlainText);
        Assert.Contains("00001234", doc.PlainText);
    }
}
