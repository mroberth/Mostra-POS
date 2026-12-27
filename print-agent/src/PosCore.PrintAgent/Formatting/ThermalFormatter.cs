using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using PosCore.PrintAgent.Models;

namespace PosCore.PrintAgent.Formatting;

/// <summary>
/// Formateador estricto de documentos térmicos (80mm = 42 cols, 58mm = 32 cols).
///
/// Reglas innegociables:
/// - Cero punto flotante: usa decimal exacto de 128 bits.
/// - Jamás trunca dígitos de montos (aunque superen 999.999.999,99 Bs).
///   Si la etiqueta + espacio + monto exceden el ancho, la etiqueta hace wrap
///   arriba y el monto completo se alinea a la derecha abajo.
/// - Totales VES y USD siempre estrictamente separados.
/// </summary>
public static partial class ThermalFormatter
{
    private static readonly Dictionary<string, string> MethodLabels = new(StringComparer.OrdinalIgnoreCase)
    {
        ["efectivo_usd"] = "Efectivo USD",
        ["efectivo_ves"] = "Efectivo Bs.",
        ["pago_movil"] = "Pago Móvil",
        ["debito"] = "Débito",
        ["credito"] = "Crédito",
        ["biopago"] = "Biopago",
        ["zelle"] = "Zelle",
    };

    public static FormattedDocument Format(
        PrintRequestEnvelope rawRequest,
        string defaultProfile = WidthProfiles.Profile80mm)
    {
        var doc = rawRequest.ResolvePayload();
        var (profile, cols) = WidthProfiles.Resolve(
            doc.PerfilAncho ?? rawRequest.PerfilAncho,
            doc.Columnas ?? rawRequest.Columnas,
            defaultProfile);

        var tipo = doc.ResolveDocumentType();
        var lines = tipo switch
        {
            "corte_parcial" => BuildShiftReportLines(doc, cols, isClosing: false),
            "cierre_caja" => BuildShiftReportLines(doc, cols, isClosing: true),
            _ => BuildSaleTicketLines(doc, cols),
        };

        var docNumber = tipo switch
        {
            "corte_parcial" => doc.NumeroDocumento ?? $"CORTE-{ExtractString(doc.SesionCajaId, "S/N")}",
            "cierre_caja" => doc.NumeroDocumento ?? $"CIERRE-{ExtractString(doc.SesionCajaId, "S/N")}",
            _ => doc.NumeroVenta ?? doc.NumeroDocumento ?? "V-00000000",
        };

        var plainLines = lines.Select(line => RenderPlainLine(line, cols));
        var plainText = string.Join("\n", plainLines) + "\n";

        return new FormattedDocument(tipo, docNumber, profile, cols, lines, plainText);
    }

    private static List<FormattedLine> BuildSaleTicketLines(PrintRequestEnvelope doc, int cols)
    {
        var lines = new List<FormattedLine>();
        var sep = new string('-', cols);
        var dsep = new string('=', cols);

        AddMerchantHeader(lines, doc.Comercio, cols);

        var fiscalStatus = (doc.EstadoFiscal ?? "ninguno").Trim().ToLowerInvariant();
        if (fiscalStatus != "impresa")
        {
            lines.Add(new FormattedLine("DOCUMENTO NO FISCAL", Align: ThermalAlign.Center, Bold: true));
        }
        else if (!string.IsNullOrWhiteSpace(doc.NumeroFacturaFiscal))
        {
            AddKvLines(lines, "Fact. Fiscal:", doc.NumeroFacturaFiscal.Trim(), cols);
        }

        lines.Add(new FormattedLine(sep));

        AddKvLines(lines, "Ticket:", doc.NumeroVenta ?? doc.NumeroDocumento ?? "V-00000000", cols);
        if (!string.IsNullOrWhiteSpace(doc.FechaEmision))
        {
            AddKvLines(lines, "Fecha/Hora:", doc.FechaEmision.Trim(), cols);
        }

        if (!string.IsNullOrWhiteSpace(doc.TerminalCodigo))
        {
            AddKvLines(lines, "Terminal:", doc.TerminalCodigo.Trim(), cols);
        }

        if (!string.IsNullOrWhiteSpace(doc.CajeroNombre))
        {
            AddKvLines(lines, "Cajero:", doc.CajeroNombre.Trim(), cols);
        }

        var tasa = ParseDecimal(doc.TasaBcv);
        AddKvLines(lines, "Tasa BCV:", $"Bs. {FormatVes(tasa, 4)}", cols);

        if (doc.Cliente is not null && (!string.IsNullOrWhiteSpace(doc.Cliente.Nombre) || !string.IsNullOrWhiteSpace(doc.Cliente.Documento)))
        {
            if (!string.IsNullOrWhiteSpace(doc.Cliente.Nombre))
            {
                foreach (var w in WrapText($"Cliente: {doc.Cliente.Nombre.Trim()}", cols))
                {
                    lines.Add(new FormattedLine(w));
                }
            }

            if (!string.IsNullOrWhiteSpace(doc.Cliente.Documento))
            {
                foreach (var w in WrapText($"CI/RIF: {doc.Cliente.Documento.Trim()}", cols))
                {
                    lines.Add(new FormattedLine(w));
                }
            }
        }

        lines.Add(new FormattedLine(sep));

        if (doc.Items is { Count: > 0 })
        {
            foreach (var item in doc.Items)
            {
                var name = (item.Nombre ?? item.Sku ?? "Producto").Trim();
                var exemptTag = item.Exento ? " (E)" : string.Empty;
                foreach (var w in WrapText(name + exemptTag, cols))
                {
                    lines.Add(new FormattedLine(w, Bold: false));
                }

                var qty = TrimQty(ParseDecimal(item.Cantidad, 1m));
                var unitVes = FormatVes(ParseDecimal(item.PrecioUnitarioVes));
                var totalVes = FormatVes(ParseDecimal(item.TotalLineaVes));
                var left = $"{qty} x Bs. {unitVes}";
                var right = $"Bs. {totalVes}";
                AddKvLines(lines, left, right, cols);
            }
        }

        lines.Add(new FormattedLine(sep));

        var totals = doc.Totales ?? new ReceiptTotals();
        AddKvLines(lines, "Subtotal:", $"Bs. {FormatVes(ParseDecimal(totals.SubtotalVes))}", cols);

        var descuento = ParseDecimal(totals.DescuentoVes);
        if (descuento > 0m)
        {
            AddKvLines(lines, "Descuento:", $"-Bs. {FormatVes(descuento)}", cols);
        }

        if (doc.DesgloseIva is { Count: > 0 })
        {
            foreach (var bucket in doc.DesgloseIva)
            {
                var rate = ParseDecimal(bucket.Tasa);
                var baseVes = ParseDecimal(bucket.BaseVes);
                var taxVes = ParseDecimal(bucket.ImpuestoVes);
                var isExempt = bucket.Exento || rate == 0m;
                var rateLabel = TrimQty(decimal.Round(rate, 2, MidpointRounding.AwayFromZero));

                if (isExempt)
                {
                    AddKvLines(lines, "Exento (E):", $"Bs. {FormatVes(baseVes)}", cols);
                }
                else
                {
                    AddKvLines(lines, $"BI ({rateLabel}%):", $"Bs. {FormatVes(baseVes)}", cols);
                    AddKvLines(lines, $"IVA ({rateLabel}%):", $"Bs. {FormatVes(taxVes)}", cols);
                }
            }
        }
        else
        {
            AddKvLines(lines, "IVA:", $"Bs. {FormatVes(ParseDecimal(totals.ImpuestoIvaVes))}", cols);
        }

        var igtf = ParseDecimal(totals.IgtfVes);
        if (igtf > 0m)
        {
            var baseIgtf = ParseDecimal(totals.BaseIgtfVes);
            if (baseIgtf > 0m)
            {
                AddKvLines(lines, "Base IGTF:", $"Bs. {FormatVes(baseIgtf)}", cols);
            }

            var igtfRate = ParseDecimal(totals.TasaIgtf);
            var igtfLabel = igtfRate > 0m
                ? $"IGTF ({TrimQty(decimal.Round(igtfRate, 2, MidpointRounding.AwayFromZero))}%):"
                : "IGTF:";
            AddKvLines(lines, igtfLabel, $"Bs. {FormatVes(igtf)}", cols);
        }

        lines.Add(new FormattedLine(dsep, Bold: true));
        AddKvLines(lines, "TOTAL Bs.:", $"Bs. {FormatVes(ParseDecimal(totals.TotalVes))}", cols, bold: true, doubleHeight: true);
        AddKvLines(lines, "Ref. USD:", $"${FormatUsd(ParseDecimal(totals.TotalUsd))}", cols, bold: true);

        if (doc.Pagos is { Count: > 0 })
        {
            lines.Add(new FormattedLine(sep));
            lines.Add(new FormattedLine("PAGOS Y VUELTOS", Bold: true));

            foreach (var p in doc.Pagos)
            {
                var method = (p.MetodoPago ?? string.Empty).Trim();
                var label = MethodLabels.GetValueOrDefault(method, method);
                var op = (p.TipoOperacion ?? "pago").Trim().ToLowerInvariant();
                if (op == "vuelto")
                {
                    label = $"Vuelto {label}";
                }
                else if (op == "reembolso")
                {
                    label = $"Reembolso {label}";
                }

                if (!string.IsNullOrWhiteSpace(p.BancoCodigo))
                {
                    label += $" [{p.BancoCodigo.Trim()}]";
                }

                if (!string.IsNullOrWhiteSpace(p.Referencia))
                {
                    label += $" #{p.Referencia.Trim()}";
                }

                var isUsd = string.Equals(p.Moneda, "USD", StringComparison.OrdinalIgnoreCase);
                var rawAmt = ParseDecimal(p.Monto);
                var amtText = isUsd
                    ? $"${FormatUsd(rawAmt)}"
                    : $"Bs. {FormatVes(rawAmt)}";

                if (op is "vuelto" or "reembolso")
                {
                    amtText = "-" + amtText;
                }

                AddKvLines(lines, label, amtText, cols);

                if (!string.IsNullOrWhiteSpace(p.DatoPagador))
                {
                    foreach (var w in WrapText($"  Pagador: {p.DatoPagador.Trim()}", cols))
                    {
                        lines.Add(new FormattedLine(w));
                    }
                }
            }
        }

        if (!string.IsNullOrWhiteSpace(doc.Comercio?.PieTicket))
        {
            lines.Add(new FormattedLine(sep));
            foreach (var w in WrapText(doc.Comercio.PieTicket, cols))
            {
                lines.Add(new FormattedLine(w, Align: ThermalAlign.Center));
            }
        }

        return lines;
    }

    private static List<FormattedLine> BuildShiftReportLines(PrintRequestEnvelope doc, int cols, bool isClosing)
    {
        var lines = new List<FormattedLine>();
        var sep = new string('-', cols);
        var dsep = new string('=', cols);

        AddMerchantHeader(lines, doc.Comercio, cols);
        lines.Add(new FormattedLine(dsep, Bold: true));
        var title = isClosing ? "CIERRE DE CAJA (Z)" : "CORTE PARCIAL (X)";
        lines.Add(new FormattedLine(title, Align: ThermalAlign.Center, Bold: true, DoubleHeight: true));
        lines.Add(new FormattedLine(dsep, Bold: true));

        if (!string.IsNullOrWhiteSpace(doc.NumeroDocumento))
        {
            AddKvLines(lines, "Documento:", doc.NumeroDocumento.Trim(), cols);
        }

        var sesion = ExtractString(doc.SesionCajaId, string.Empty);
        if (!string.IsNullOrEmpty(sesion))
        {
            AddKvLines(lines, "Sesión:", $"#{sesion}", cols);
        }

        if (!string.IsNullOrWhiteSpace(doc.TerminalCodigo))
        {
            AddKvLines(lines, "Terminal:", doc.TerminalCodigo.Trim(), cols);
        }

        if (!string.IsNullOrWhiteSpace(doc.CajeroNombre))
        {
            AddKvLines(lines, "Cajero:", doc.CajeroNombre.Trim(), cols);
        }

        if (!string.IsNullOrWhiteSpace(doc.FechaApertura))
        {
            AddKvLines(lines, "Apertura:", doc.FechaApertura.Trim(), cols);
        }

        var fechaRef = isClosing
            ? (doc.FechaCierre ?? doc.FechaEmision)
            : doc.FechaEmision;
        if (!string.IsNullOrWhiteSpace(fechaRef))
        {
            AddKvLines(lines, isClosing ? "Cierre:" : "Emisión:", fechaRef.Trim(), cols);
        }

        var tasa = ParseDecimal(doc.TasaCierreBcv ?? doc.TasaBcv);
        if (tasa > 0m)
        {
            AddKvLines(lines, isClosing ? "Tasa cierre:" : "Tasa BCV:", $"Bs. {FormatVes(tasa, 4)}", cols);
        }

        if (doc.ResumenVentas is not null)
        {
            lines.Add(new FormattedLine(sep));
            lines.Add(new FormattedLine("RESUMEN DE VENTAS", Bold: true));
            var completed = doc.ResumenVentas.VentasCompletadas ?? doc.ResumenVentas.CantidadVentas ?? 0;
            AddKvLines(lines, "Completadas:", completed.ToString(CultureInfo.InvariantCulture), cols);
            if (doc.ResumenVentas.VentasAnuladas.HasValue)
            {
                AddKvLines(lines, "Anuladas:", doc.ResumenVentas.VentasAnuladas.Value.ToString(CultureInfo.InvariantCulture), cols);
            }
        }

        // Sección BOLÍVARES (VES) — estrictamente separada de USD
        var ves = doc.TotalesVes ?? new CurrencyCloseTotals();
        lines.Add(new FormattedLine(sep));
        lines.Add(new FormattedLine("TOTALES EN BOLÍVARES (VES)", Bold: true));
        AddCurrencyCloseSection(
            lines,
            ves,
            cols,
            isUsd: false,
            isClosing: isClosing,
            countedOverride: doc.EfectivoContadoVes,
            diffOverride: doc.DiferenciaVes);

        // Sección DÓLARES (USD) — estrictamente separada de VES
        var usd = doc.TotalesUsd ?? new CurrencyCloseTotals();
        lines.Add(new FormattedLine(sep));
        lines.Add(new FormattedLine("TOTALES EN DÓLARES (USD)", Bold: true));
        AddCurrencyCloseSection(
            lines,
            usd,
            cols,
            isUsd: true,
            isClosing: isClosing,
            countedOverride: doc.EfectivoContadoUsd,
            diffOverride: doc.DiferenciaUsd);

        if (doc.FlujoPorMetodo is { Count: > 0 })
        {
            var vesRows = doc.FlujoPorMetodo.Where(r => string.Equals(r.Moneda, "VES", StringComparison.OrdinalIgnoreCase)).ToList();
            var usdRows = doc.FlujoPorMetodo.Where(r => string.Equals(r.Moneda, "USD", StringComparison.OrdinalIgnoreCase)).ToList();

            if (vesRows.Count > 0)
            {
                lines.Add(new FormattedLine(sep));
                lines.Add(new FormattedLine("DETALLE POR MÉTODO (VES)", Bold: true));
                foreach (var r in vesRows)
                {
                    var label = MethodLabels.GetValueOrDefault(r.MetodoPago ?? string.Empty, r.MetodoPago ?? "Otro");
                    AddKvLines(lines, label, $"Bs. {FormatVes(ParseDecimal(r.MontoNeto))}", cols);
                }
            }

            if (usdRows.Count > 0)
            {
                lines.Add(new FormattedLine(sep));
                lines.Add(new FormattedLine("DETALLE POR MÉTODO (USD)", Bold: true));
                foreach (var r in usdRows)
                {
                    var label = MethodLabels.GetValueOrDefault(r.MetodoPago ?? string.Empty, r.MetodoPago ?? "Otro");
                    AddKvLines(lines, label, $"${FormatUsd(ParseDecimal(r.MontoNeto))}", cols);
                }
            }
        }

        var notes = doc.NotasCierre ?? doc.Observaciones;
        if (!string.IsNullOrWhiteSpace(notes))
        {
            lines.Add(new FormattedLine(sep));
            lines.Add(new FormattedLine("NOTAS:", Bold: true));
            foreach (var w in WrapText(notes, cols))
            {
                lines.Add(new FormattedLine(w));
            }
        }

        lines.Add(new FormattedLine(dsep));
        lines.Add(new FormattedLine(isClosing ? "Fin de cierre Z" : "Fin de corte parcial X", Align: ThermalAlign.Center));

        return lines;
    }

    private static void AddCurrencyCloseSection(
        List<FormattedLine> lines,
        CurrencyCloseTotals data,
        int cols,
        bool isUsd,
        bool isClosing,
        JsonElement? countedOverride,
        JsonElement? diffOverride)
    {
        string Fmt(decimal value)
        {
            var isNeg = value < 0m;
            var abs = Math.Abs(value);
            var formatted = isUsd ? $"${FormatUsd(abs)}" : $"Bs. {FormatVes(abs)}";
            return isNeg ? $"-{formatted}" : formatted;
        }
        string FmtSigned(decimal value)
        {
            if (value == 0m) return Fmt(0m);
            return value > 0m ? $"+{Fmt(value)}" : Fmt(value);
        }

        var inicial = ParseDecimal(data.EfectivoInicial);
        var ventasIn = ParseDecimal(data.VentasEfectivoEntradas);
        var ventasOut = ParseDecimal(data.VentasEfectivoSalidas);
        var ventasNeto = ParseDecimal(data.VentasEfectivoNeto);
        var ingManual = ParseDecimal(data.IngresosManuales);
        var egrManual = ParseDecimal(data.EgresosManuales);
        var otrosNeto = ParseDecimal(data.OtrosMetodosNeto);
        var esperado = ParseDecimal(data.EfectivoEsperado);
        var totalNeto = ParseDecimal(data.TotalNetoMoneda);

        AddKvLines(lines, "Efectivo inicial:", Fmt(inicial), cols);
        if (ventasIn != 0m || ventasOut != 0m)
        {
            AddKvLines(lines, "Efec. cobrado:", Fmt(ventasIn), cols);
            if (ventasOut != 0m)
            {
                AddKvLines(lines, "Vueltos efec.:", Fmt(-Math.Abs(ventasOut)), cols);
            }
        }

        AddKvLines(lines, "Ventas efec. neto:", Fmt(ventasNeto), cols);
        if (ingManual != 0m)
        {
            AddKvLines(lines, "Ingresos manuales:", Fmt(ingManual), cols);
        }
        if (egrManual != 0m)
        {
            AddKvLines(lines, "Egresos manuales:", Fmt(-Math.Abs(egrManual)), cols);
        }
        if (otrosNeto != 0m)
        {
            AddKvLines(lines, "Otros métodos:", Fmt(otrosNeto), cols);
        }

        var tag = isUsd ? "USD" : "Bs.";
        AddKvLines(lines, $"Efec. esperado {tag}:", Fmt(esperado), cols, bold: true);

        if (isClosing)
        {
            var countedEl = countedOverride ?? data.EfectivoContado;
            var diffEl = diffOverride ?? data.Diferencia;
            var counted = ParseDecimal(countedEl);
            var diff = diffEl.HasValue && diffEl.Value.ValueKind != JsonValueKind.Null
                ? ParseDecimal(diffEl)
                : counted - esperado;

            AddKvLines(lines, $"Efec. contado {tag}:", Fmt(counted), cols, bold: true);
            AddKvLines(lines, $"Diferencia {tag}:", FmtSigned(diff), cols, bold: true);
        }

        if (totalNeto != 0m)
        {
            AddKvLines(lines, $"Total neto {tag}:", Fmt(totalNeto), cols, bold: true);
        }
    }

    private static void AddMerchantHeader(List<FormattedLine> lines, MerchantInfo? merchant, int cols)
    {
        if (merchant is null)
        {
            return;
        }

        if (!string.IsNullOrWhiteSpace(merchant.Nombre))
        {
            foreach (var w in WrapText(merchant.Nombre, cols))
            {
                lines.Add(new FormattedLine(w, Align: ThermalAlign.Center, Bold: true));
            }
        }

        if (!string.IsNullOrWhiteSpace(merchant.Rif))
        {
            lines.Add(new FormattedLine($"RIF: {merchant.Rif.Trim()}", Align: ThermalAlign.Center));
        }

        if (!string.IsNullOrWhiteSpace(merchant.Direccion))
        {
            foreach (var w in WrapText(merchant.Direccion, cols))
            {
                lines.Add(new FormattedLine(w, Align: ThermalAlign.Center));
            }
        }

        if (!string.IsNullOrWhiteSpace(merchant.Telefono))
        {
            lines.Add(new FormattedLine($"Tel: {merchant.Telefono.Trim()}", Align: ThermalAlign.Center));
        }
    }

    /// <summary>
    /// Jamás trunca el valor de la derecha (monto). Si etiqueta + espacio + valor exceden cols,
    /// hace wrap de la etiqueta en múltiples líneas arriba y alinea el monto completo a la derecha.
    /// </summary>
    public static List<string> KvLinesWithoutTruncatingAmount(string label, string amount, int cols)
    {
        var cleanLabel = label.Trim();
        var cleanAmount = amount.Trim();

        if (cleanLabel.Length + 1 + cleanAmount.Length <= cols)
        {
            var spaces = cols - cleanLabel.Length - cleanAmount.Length;
            return [cleanLabel + new string(' ', spaces) + cleanAmount];
        }

        var output = WrapText(cleanLabel, cols);
        var pad = Math.Max(0, cols - cleanAmount.Length);
        output.Add(new string(' ', pad) + cleanAmount);
        return output;
    }

    private static void AddKvLines(
        List<FormattedLine> lines,
        string label,
        string value,
        int cols,
        bool bold = false,
        bool doubleHeight = false)
    {
        foreach (var l in KvLinesWithoutTruncatingAmount(label, value, cols))
        {
            lines.Add(new FormattedLine(l, Align: ThermalAlign.Left, Bold: bold, DoubleHeight: doubleHeight));
        }
    }

    public static List<string> WrapText(string text, int cols)
    {
        var result = new List<string>();
        if (string.IsNullOrWhiteSpace(text) || cols <= 0)
        {
            return result;
        }

        foreach (var paragraph in text.Replace("\r\n", "\n").Split('\n'))
        {
            var trimmed = paragraph.Trim();
            if (trimmed.Length == 0)
            {
                continue;
            }

            var words = trimmed.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            var current = new StringBuilder();

            foreach (var word in words)
            {
                if (current.Length == 0)
                {
                    if (word.Length <= cols)
                    {
                        current.Append(word);
                    }
                    else
                    {
                        for (var i = 0; i < word.Length; i += cols)
                        {
                            var chunk = word.Substring(i, Math.Min(cols, word.Length - i));
                            if (i + cols < word.Length)
                            {
                                result.Add(chunk);
                            }
                            else
                            {
                                current.Append(chunk);
                            }
                        }
                    }
                }
                else if (current.Length + 1 + word.Length <= cols)
                {
                    current.Append(' ').Append(word);
                }
                else
                {
                    result.Add(current.ToString());
                    current.Clear();

                    if (word.Length <= cols)
                    {
                        current.Append(word);
                    }
                    else
                    {
                        for (var i = 0; i < word.Length; i += cols)
                        {
                            var chunk = word.Substring(i, Math.Min(cols, word.Length - i));
                            if (i + cols < word.Length)
                            {
                                result.Add(chunk);
                            }
                            else
                            {
                                current.Append(chunk);
                            }
                        }
                    }
                }
            }

            if (current.Length > 0)
            {
                result.Add(current.ToString());
            }
        }

        return result;
    }

    private static string RenderPlainLine(FormattedLine line, int cols)
    {
        if (line.Align == ThermalAlign.Center && line.Text.Length < cols)
        {
            var leftPad = (cols - line.Text.Length) / 2;
            return new string(' ', leftPad) + line.Text;
        }

        if (line.Align == ThermalAlign.Right && line.Text.Length < cols)
        {
            return new string(' ', cols - line.Text.Length) + line.Text;
        }

        return line.Text;
    }

    public static decimal ParseDecimal(JsonElement? element, decimal fallback = 0m)
    {
        if (element is null)
        {
            return fallback;
        }

        var el = element.Value;
        return el.ValueKind switch
        {
            JsonValueKind.Number => el.TryGetDecimal(out var dec) ? dec : fallback,
            JsonValueKind.String => ParseDecimalString(el.GetString(), fallback),
            _ => fallback,
        };
    }

    public static decimal ParseDecimalString(string? raw, decimal fallback = 0m)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return fallback;
        }

        var cleaned = raw.Trim()
            .Replace("Bs.", "", StringComparison.OrdinalIgnoreCase)
            .Replace("Bs", "", StringComparison.OrdinalIgnoreCase)
            .Replace("$", "")
            .Replace(" ", "");

        // Si contiene ambos '.' y ',', el último separador es el decimal
        var lastDot = cleaned.LastIndexOf('.');
        var lastComma = cleaned.LastIndexOf(',');
        if (lastDot >= 0 && lastComma >= 0)
        {
            if (lastComma > lastDot)
            {
                // Formato venezolano: 1.234.567,89
                cleaned = cleaned.Replace(".", "").Replace(',', '.');
            }
            else
            {
                // Formato inglés: 1,234,567.89
                cleaned = cleaned.Replace(",", "");
            }
        }
        else if (lastComma >= 0)
        {
            cleaned = cleaned.Replace(',', '.');
        }

        return decimal.TryParse(cleaned, NumberStyles.Number | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out var parsed)
            ? parsed
            : fallback;
    }

    public static string FormatVes(decimal value, int decimals = 2)
    {
        var rounded = decimal.Round(value, decimals, MidpointRounding.AwayFromZero);
        var isNeg = rounded < 0m;
        var abs = Math.Abs(rounded);
        var format = decimals > 0 ? $"0.{new string('0', decimals)}" : "0";
        var raw = abs.ToString(format, CultureInfo.InvariantCulture);
        var parts = raw.Split('.');
        var intGrouped = ThousandsRegex().Replace(parts[0], ".");
        var formatted = decimals > 0 && parts.Length > 1
            ? $"{intGrouped},{parts[1]}"
            : intGrouped;
        return isNeg ? $"-{formatted}" : formatted;
    }

    public static string FormatUsd(decimal value, int decimals = 2)
    {
        var rounded = decimal.Round(value, decimals, MidpointRounding.AwayFromZero);
        var isNeg = rounded < 0m;
        var abs = Math.Abs(rounded);
        var format = decimals > 0 ? $"0.{new string('0', decimals)}" : "0";
        var raw = abs.ToString(format, CultureInfo.InvariantCulture);
        var parts = raw.Split('.');
        var intGrouped = ThousandsRegex().Replace(parts[0], ",");
        var formatted = decimals > 0 && parts.Length > 1
            ? $"{intGrouped}.{parts[1]}"
            : intGrouped;
        return isNeg ? $"-{formatted}" : formatted;
    }

    private static string TrimQty(decimal value)
    {
        var str = value.ToString("0.####", CultureInfo.InvariantCulture);
        return str;
    }

    private static string ExtractString(JsonElement? el, string fallback)
    {
        if (el is null)
        {
            return fallback;
        }

        return el.Value.ValueKind switch
        {
            JsonValueKind.String => el.Value.GetString() ?? fallback,
            JsonValueKind.Number => el.Value.GetRawText(),
            _ => fallback,
        };
    }

    [GeneratedRegex(@"\B(?=(\d{3})+(?!\d))")]
    private static partial Regex ThousandsRegex();
}
