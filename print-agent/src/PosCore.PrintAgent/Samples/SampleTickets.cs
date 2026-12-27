using System.Text.Json;
using PosCore.PrintAgent.Models;

namespace PosCore.PrintAgent.Samples;

public static class SampleTickets
{
    public static PrintRequestEnvelope Build(string? tipo, string profile, bool openDrawer = false)
    {
        var normalized = string.IsNullOrWhiteSpace(tipo) ? "ticket_venta" : tipo.Trim().ToLowerInvariant();
        return normalized switch
        {
            "corte_parcial" => BuildCorteParcial(profile, openDrawer),
            "cierre_caja" => BuildCierreCaja(profile, openDrawer),
            _ => BuildVenta(profile, openDrawer),
        };
    }

    private static PrintRequestEnvelope BuildVenta(string profile, bool openDrawer)
    {
        var json = """
        {
          "tipo": "ticket_venta",
          "estado_fiscal": "ninguno",
          "numero_venta": "V-00001842",
          "fecha_emision": "2026-12-23 11:05:42",
          "terminal_codigo": "CAJA-01",
          "cajero_nombre": "María Pérez",
          "tasa_bcv": "948.4600",
          "comercio": {
            "nombre": "Comercializadora El Ávila C.A.",
            "rif": "J-40123456-7",
            "direccion": "Av. Francisco de Miranda, Chacao, Caracas",
            "telefono": "+58 212-5550199",
            "pie_ticket": "¡Gracias por su compra! Vuelva pronto."
          },
          "cliente": {
            "documento": "V-18456123",
            "nombre": "José Ángel Niño Rodríguez"
          },
          "items": [
            {
              "sku": "HAR-01",
              "nombre": "Harina de Maíz Precocida 1 kg",
              "cantidad": "3",
              "precio_unitario_ves": "1422.69",
              "precio_unitario_usd": "1.50",
              "total_linea_ves": "4268.07",
              "total_linea_usd": "4.50",
              "exento": true
            },
            {
              "sku": "CAF-02",
              "nombre": "Café Molido Selección Española 500 g",
              "cantidad": "1",
              "precio_unitario_ves": "6164.99",
              "precio_unitario_usd": "6.50",
              "total_linea_ves": "6164.99",
              "total_linea_usd": "6.50",
              "exento": false
            }
          ],
          "desglose_iva": [
            {
              "tasa": "0.0000",
              "base_ves": "4268.07",
              "impuesto_ves": "0.00",
              "exento": true
            },
            {
              "tasa": "16.0000",
              "base_ves": "6164.99",
              "impuesto_ves": "986.40",
              "exento": false
            }
          ],
          "totales": {
            "subtotal_ves": "10433.06",
            "descuento_ves": "0.00",
            "impuesto_iva_ves": "986.40",
            "base_igtf_ves": "9484.60",
            "tasa_igtf": "3.00",
            "igtf_ves": "284.54",
            "total_ves": "11704.00",
            "total_usd": "12.34"
          },
          "pagos": [
            {
              "tipo_operacion": "pago",
              "metodo_pago": "efectivo_usd",
              "moneda": "USD",
              "monto": "10.00"
            },
            {
              "tipo_operacion": "pago",
              "metodo_pago": "pago_movil",
              "moneda": "VES",
              "monto": "2500.00",
              "referencia": "884422",
              "banco_codigo": "0102",
              "dato_pagador": "0412-5550199"
            },
            {
              "tipo_operacion": "vuelto",
              "metodo_pago": "efectivo_ves",
              "moneda": "VES",
              "monto": "280.60"
            }
          ]
        }
        """;

        var envelope = JsonSerializer.Deserialize<PrintRequestEnvelope>(json)!;
        envelope.PerfilAncho = profile;
        envelope.AbrirCajon = openDrawer;
        return envelope;
    }

    private static PrintRequestEnvelope BuildCorteParcial(string profile, bool openDrawer)
    {
        var json = """
        {
          "tipo": "corte_parcial",
          "numero_documento": "CORTE-0042",
          "sesion_caja_id": 42,
          "terminal_codigo": "CAJA-01",
          "cajero_nombre": "María Pérez",
          "fecha_apertura": "2026-12-23 08:00:00",
          "fecha_emision": "2026-12-23 13:30:00",
          "tasa_bcv": "948.4600",
          "comercio": {
            "nombre": "Comercializadora El Ávila C.A.",
            "rif": "J-40123456-7"
          },
          "resumen_ventas": {
            "ventas_completadas": 18,
            "ventas_anuladas": 1
          },
          "totales_ves": {
            "efectivo_inicial": "5000.00",
            "ventas_efectivo_entradas": "48250.00",
            "ventas_efectivo_salidas": "3120.50",
            "ventas_efectivo_neto": "45129.50",
            "ingresos_manuales": "0.00",
            "egresos_manuales": "1500.00",
            "otros_metodos_neto": "124800.40",
            "efectivo_esperado": "48629.50",
            "total_neto_moneda": "169929.90"
          },
          "totales_usd": {
            "efectivo_inicial": "40.00",
            "ventas_efectivo_entradas": "185.00",
            "ventas_efectivo_salidas": "15.00",
            "ventas_efectivo_neto": "170.00",
            "ingresos_manuales": "0.00",
            "egresos_manuales": "0.00",
            "otros_metodos_neto": "62.50",
            "efectivo_esperado": "210.00",
            "total_neto_moneda": "232.50"
          },
          "flujo_por_metodo": [
            { "moneda": "VES", "metodo_pago": "efectivo_ves", "monto_neto": "45129.50" },
            { "moneda": "VES", "metodo_pago": "pago_movil", "monto_neto": "68300.40" },
            { "moneda": "VES", "metodo_pago": "debito", "monto_neto": "56500.00" },
            { "moneda": "USD", "metodo_pago": "efectivo_usd", "monto_neto": "170.00" },
            { "moneda": "USD", "metodo_pago": "zelle", "monto_neto": "62.50" }
          ]
        }
        """;

        var envelope = JsonSerializer.Deserialize<PrintRequestEnvelope>(json)!;
        envelope.PerfilAncho = profile;
        envelope.AbrirCajon = openDrawer;
        return envelope;
    }

    private static PrintRequestEnvelope BuildCierreCaja(string profile, bool openDrawer)
    {
        var json = """
        {
          "tipo": "cierre_caja",
          "numero_documento": "CIERRE-0042",
          "sesion_caja_id": 42,
          "terminal_codigo": "CAJA-01",
          "cajero_nombre": "María Pérez",
          "fecha_apertura": "2026-12-23 08:00:00",
          "fecha_cierre": "2026-12-23 19:45:10",
          "tasa_cierre_bcv": "948.4600",
          "comercio": {
            "nombre": "Comercializadora El Ávila C.A.",
            "rif": "J-40123456-7"
          },
          "resumen_ventas": {
            "ventas_completadas": 47,
            "ventas_anuladas": 2
          },
          "totales_ves": {
            "efectivo_inicial": "5000.00",
            "ventas_efectivo_entradas": "125400.00",
            "ventas_efectivo_salidas": "7400.00",
            "ventas_efectivo_neto": "118000.00",
            "ingresos_manuales": "0.00",
            "egresos_manuales": "10000.00",
            "otros_metodos_neto": "389500.75",
            "efectivo_esperado": "113000.00",
            "total_neto_moneda": "507500.75"
          },
          "efectivo_contado_ves": "112950.00",
          "diferencia_ves": "-50.00",
          "totales_usd": {
            "efectivo_inicial": "40.00",
            "ventas_efectivo_entradas": "420.00",
            "ventas_efectivo_salidas": "35.00",
            "ventas_efectivo_neto": "385.00",
            "ingresos_manuales": "0.00",
            "egresos_manuales": "0.00",
            "otros_metodos_neto": "140.00",
            "efectivo_esperado": "425.00",
            "total_neto_moneda": "525.00"
          },
          "efectivo_contado_usd": "425.00",
          "diferencia_usd": "0.00",
          "notas_cierre": "Cierre verificado con supervisión. Faltante mínimo por redondeo de sencillo en bolívares."
        }
        """;

        var envelope = JsonSerializer.Deserialize<PrintRequestEnvelope>(json)!;
        envelope.PerfilAncho = profile;
        envelope.AbrirCajon = openDrawer;
        return envelope;
    }
}
