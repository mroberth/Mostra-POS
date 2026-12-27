/**
 * Renderizado offline de comprobante como imagen PNG (Canvas) y enlace rápido de WhatsApp (COM-04).
 */
import type { PrintReceiptPayload } from './printAdapter';
import { formatRateBCV, formatUSD, formatVES } from '../utils/money';

export function buildWhatsAppShareUrl(receipt: PrintReceiptPayload, phone?: string | null): string {
  const lines = [
    `*${receipt.comercio.nombre}*`,
    receipt.comercio.rif ? `RIF: ${receipt.comercio.rif}` : null,
    `Ticket: ${receipt.numero_venta}`,
    `Fecha: ${receipt.fecha_emision}`,
    `Tasa BCV: ${formatRateBCV(receipt.tasa_bcv)}`,
    '---',
    ...receipt.items.slice(0, 15).map(
      (item) => `${item.cantidad}x ${item.nombre}: ${formatVES(item.total_linea_ves)}`,
    ),
    '---',
    `*Total Bs.: ${formatVES(receipt.totales.total_ves)}*`,
    `Ref. USD: ${formatUSD(receipt.totales.total_usd)}`,
    receipt.comercio.pie_ticket || null,
  ].filter(Boolean);

  const digits = (phone || '').replace(/\D/g, '');
  const text = encodeURIComponent(lines.join('\n'));
  return digits ? `https://wa.me/${digits}?text=${text}` : `https://wa.me/?text=${text}`;
}

export async function renderReceiptPngBlob(receipt: PrintReceiptPayload): Promise<Blob> {
  const width = 420;
  const lineHeight = 20;
  const lines: string[] = [];

  lines.push(receipt.comercio.nombre.toUpperCase());
  if (receipt.comercio.rif) lines.push(`RIF: ${receipt.comercio.rif}`);
  if (receipt.comercio.direccion) lines.push(receipt.comercio.direccion);
  lines.push('DOCUMENTO NO FISCAL');
  lines.push('----------------------------------------');
  lines.push(`Ticket: ${receipt.numero_venta}`);
  lines.push(`Fecha: ${receipt.fecha_emision}`);
  lines.push(`Tasa BCV: ${formatRateBCV(receipt.tasa_bcv)}`);
  if (receipt.cliente) {
    lines.push(`Cliente: ${receipt.cliente.nombre}`);
  }
  lines.push('----------------------------------------');
  for (const item of receipt.items) {
    lines.push(item.nombre.slice(0, 40));
    lines.push(`  ${item.cantidad} x ${formatVES(item.precio_unitario_ves)} = ${formatVES(item.total_linea_ves)}`);
  }
  lines.push('----------------------------------------');
  lines.push(`Subtotal: ${formatVES(receipt.totales.subtotal_ves)}`);
  lines.push(`IVA: ${formatVES(receipt.totales.impuesto_iva_ves)}`);
  lines.push(`TOTAL Bs.: ${formatVES(receipt.totales.total_ves)}`);
  lines.push(`Ref. USD: ${formatUSD(receipt.totales.total_usd)}`);
  if (receipt.comercio.pie_ticket) {
    lines.push('----------------------------------------');
    lines.push(receipt.comercio.pie_ticket.slice(0, 40));
  }

  const height = Math.max(240, lines.length * lineHeight + 48);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo generar la imagen del ticket.');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#0A1136';
  ctx.font = '13px monospace';

  lines.forEach((line, idx) => {
    const isTitle = idx === 0;
    ctx.font = isTitle ? 'bold 15px monospace' : '13px monospace';
    ctx.fillText(line, 18, 30 + idx * lineHeight);
  });

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('No se pudo exportar el PNG del comprobante.'));
    }, 'image/png');
  });
}
