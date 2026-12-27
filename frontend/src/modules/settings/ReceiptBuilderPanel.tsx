import { useEffect, useMemo, useState } from 'react';
import { ApiClientError, resolveMediaUrl } from '../../shared/api/client';
import { Button, InputField, StatusBadge, useToast } from '../../shared/components';
import { generateQrMatrix } from '../../shared/utils/qrSvg';
import { catalogApi } from '../catalog/catalogApi';
import type { CategoryItem } from '../catalog/types';
import { settingsApi } from './settingsApi';
import type { ReceiptBlockConfig, SettingsResponse } from './types';

export interface ReceiptBuilderPanelProps {
  canManageSettings: boolean;
  values: Record<string, unknown>;
  onSettingsUpdated: (next: SettingsResponse) => void;
}

const BLOCK_LABELS: Record<ReceiptBlockConfig['id'], { title: string; desc: string }> = {
  logo: { title: 'Logotipo térmico', desc: 'Cabecera gráfica monocromática ESC/POS.' },
  datos_comercio: { title: 'Datos del comercio', desc: 'Nombre comercial, RIF, dirección y teléfono.' },
  aviso_fiscal: { title: 'Aviso fiscal / Nro. ticket', desc: 'Etiqueta DOCUMENTO NO FISCAL, fecha, hora y tasa BCV.' },
  vendedor: { title: 'Vendedor / Cajero', desc: 'Nombre del operador que emitió la venta.' },
  cliente: { title: 'Datos del cliente', desc: 'Nombre y cédula o RIF cuando está asignado.' },
  items: { title: 'Productos y cantidades', desc: 'Líneas de la venta con precios en Bs y marca (E).' },
  ahorro_mayor: { title: 'Ahorro por tarifa Mayor', desc: 'Resalta cuánto ahorró el cliente llevando al mayor.' },
  totales: { title: 'Totales e impuestos', desc: 'Subtotal, desglose IVA, Base IGTF, Total Bs y Ref. USD.' },
  pagos: { title: 'Pagos y vueltos', desc: 'Métodos usados, banco, referencia y vueltos entregados.' },
  garantias_categoria: { title: 'Garantías por categoría', desc: 'Leyendas de garantía según los productos vendidos.' },
  qr: { title: 'Código QR (WhatsApp / IG)', desc: 'Acceso rápido a tus canales digitales al pie del ticket.' },
  pie_ticket: { title: 'Mensaje final', desc: 'Texto de despedida configurado en Comercio.' },
};

const DEFAULT_BLOCKS: ReceiptBlockConfig[] = [
  { id: 'logo', activo: false },
  { id: 'datos_comercio', activo: true },
  { id: 'aviso_fiscal', activo: true },
  { id: 'vendedor', activo: true },
  { id: 'cliente', activo: true },
  { id: 'items', activo: true },
  { id: 'ahorro_mayor', activo: true },
  { id: 'totales', activo: true },
  { id: 'pagos', activo: true },
  { id: 'garantias_categoria', activo: true },
  { id: 'qr', activo: false },
  { id: 'pie_ticket', activo: true },
];

function parseBlocks(raw: unknown): ReceiptBlockConfig[] {
  if (Array.isArray(raw) && raw.length > 0) {
    return raw
      .filter(
        (b): b is ReceiptBlockConfig =>
          Boolean(b) &&
          typeof b === 'object' &&
          typeof (b as { id?: unknown }).id === 'string' &&
          (b as { id: string }).id in BLOCK_LABELS,
      )
      .map((b) => ({ id: b.id, activo: Boolean(b.activo) }));
  }
  return DEFAULT_BLOCKS;
}

function parseWarranties(raw: unknown): Record<string, string> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === 'string') out[k] = v;
    }
    return out;
  }
  return {};
}

export function ReceiptBuilderPanel({
  canManageSettings,
  values,
  onSettingsUpdated,
}: ReceiptBuilderPanelProps) {
  const { showToast } = useToast();

  const [blocks, setBlocks] = useState<ReceiptBlockConfig[]>(() =>
    parseBlocks(values['impresion.bloques_ticket']),
  );
  const [qrUrl, setQrUrl] = useState<string>(String(values['impresion.qr_url'] ?? ''));
  const [qrLabel, setQrLabel] = useState<string>(
    String(values['impresion.qr_etiqueta'] ?? 'Síguenos en WhatsApp'),
  );
  const [warranties, setWarranties] = useState<Record<string, string>>(() =>
    parseWarranties(values['impresion.garantias_categoria']),
  );
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setBlocks(parseBlocks(values['impresion.bloques_ticket']));
    setQrUrl(String(values['impresion.qr_url'] ?? ''));
    setQrLabel(String(values['impresion.qr_etiqueta'] ?? 'Síguenos en WhatsApp'));
    setWarranties(parseWarranties(values['impresion.garantias_categoria']));
  }, [values]);

  useEffect(() => {
    const controller = new AbortController();
    catalogApi
      .listCategories(false, controller.signal)
      .then((res) => setCategories(res.data))
      .catch(() => {
        // Silencioso si no hay categorías o permiso
      });
    return () => controller.abort();
  }, []);

  const qrMatrix = useMemo(() => (qrUrl.trim() ? generateQrMatrix(qrUrl.trim()) : null), [qrUrl]);
  const logoUrl = resolveMediaUrl(
    typeof values['comercio.ruta_logo'] === 'string' && values['comercio.ruta_logo'].trim() !== ''
      ? values['comercio.ruta_logo']
      : null,
  );

  const toggleBlock = (id: ReceiptBlockConfig['id']) => {
    setBlocks((prev) => prev.map((b) => (b.id === id ? { ...b, activo: !b.activo } : b)));
  };

  const moveBlock = (index: number, delta: -1 | 1) => {
    setBlocks((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await settingsApi.updateValues({
        'impresion.bloques_ticket': blocks,
        'impresion.qr_url': qrUrl.trim(),
        'impresion.qr_etiqueta': qrLabel.trim(),
        'impresion.garantias_categoria': warranties,
      });
      onSettingsUpdated(res.data);
      showToast('Diseño de comprobante guardado', 'success');
    } catch (err) {
      showToast(
        err instanceof ApiClientError
          ? err.message
          : 'No se pudo guardar el diseño del comprobante.',
        'error',
      );
    } finally {
      setSaving(false);
    }
  };

  const activeWarrantiesList = useMemo(
    () => Object.values(warranties).map((t) => t.trim()).filter(Boolean),
    [warranties],
  );

  return (
    <section className="rounded-lg border border-line-subtle bg-surface p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-line-subtle pb-3">
        <div>
          <h2 className="text-[16px] font-bold text-ink-primary">
            Constructor visual de comprobantes
          </h2>
          <p className="text-[13px] text-ink-secondary">
            Activa, desactiva y reordena los bloques del ticket POS-80C. Incluye ahorro Mayor, vendedor, garantías por categoría y QR.
          </p>
        </div>
        <StatusBadge variant="neutral">
          {String(values['impresion.columnas_ticket'] ?? '42')} col.
        </StatusBadge>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <div className="space-y-2">
            <h3 className="text-[14px] font-bold text-ink-primary">Orden y visibilidad de bloques</h3>
            <ul className="divide-y divide-line-subtle rounded-lg border border-line-subtle bg-canvas">
              {blocks.map((block, idx) => {
                const meta = BLOCK_LABELS[block.id];
                return (
                  <li
                    key={block.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                  >
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                      <input
                        type="checkbox"
                        checked={block.activo}
                        onChange={() => toggleBlock(block.id)}
                        disabled={!canManageSettings}
                        className="h-4 w-4 shrink-0 rounded-xs border border-line-strong"
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-semibold text-ink-primary">
                          {meta.title}
                        </span>
                        <span className="block truncate text-[12px] text-ink-secondary">
                          {meta.desc}
                        </span>
                      </span>
                    </label>
                    {canManageSettings && (
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="min-h-[36px] min-w-[36px] px-2"
                          disabled={idx === 0}
                          aria-label={`Subir ${meta.title}`}
                          onClick={() => moveBlock(idx, -1)}
                        >
                          ↑
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="min-h-[36px] min-w-[36px] px-2"
                          disabled={idx === blocks.length - 1}
                          aria-label={`Bajar ${meta.title}`}
                          onClick={() => moveBlock(idx, 1)}
                        >
                          ↓
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="space-y-3 border-t border-line-subtle pt-4">
            <h3 className="text-[14px] font-bold text-ink-primary">Código QR en el ticket</h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <InputField
                label="Enlace WhatsApp / Instagram / Web"
                placeholder="https://wa.me/584121234567"
                maxLength={255}
                value={qrUrl}
                onChange={(e) => setQrUrl(e.target.value)}
                disabled={!canManageSettings}
                hint="Se genera de forma offline (sin internet)."
              />
              <InputField
                label="Etiqueta junto al QR"
                maxLength={80}
                value={qrLabel}
                onChange={(e) => setQrLabel(e.target.value)}
                disabled={!canManageSettings}
              />
            </div>
          </div>

          <div className="space-y-3 border-t border-line-subtle pt-4">
            <h3 className="text-[14px] font-bold text-ink-primary">Garantías por categoría</h3>
            <p className="text-[12px] text-ink-secondary">
              Cuando un ticket incluye productos de una categoría con texto configurado, se imprimirá automáticamente en el bloque de garantía.
            </p>
            {categories.length === 0 ? (
              <p className="text-[12px] text-ink-secondary">
                No hay categorías activas registradas todavía.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {categories.map((cat) => (
                  <InputField
                    key={cat.id}
                    label={cat.nombre}
                    maxLength={200}
                    placeholder="Ej. Garantía 30 días con caja y ticket."
                    value={warranties[String(cat.id)] ?? ''}
                    onChange={(e) =>
                      setWarranties((prev) => ({ ...prev, [String(cat.id)]: e.target.value }))
                    }
                    disabled={!canManageSettings}
                  />
                ))}
              </div>
            )}
          </div>

          {canManageSettings && (
            <div className="flex justify-end border-t border-line-subtle pt-4">
              <Button
                type="button"
                variant="primary"
                size="md"
                className="min-h-[44px]"
                isLoading={saving}
                onClick={() => void handleSave()}
              >
                Guardar diseño
              </Button>
            </div>
          )}
        </div>

        {/* Vista previa interactiva en vivo */}
        <aside className="self-start rounded-lg border border-line-subtle bg-canvas p-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-ink-primary">Vista previa del ticket</h3>
            <StatusBadge variant="neutral">En vivo</StatusBadge>
          </div>
          <div className="space-y-2 rounded-md border border-line-subtle bg-surface p-4 font-mono text-[11px] leading-relaxed text-ink-primary">
            {blocks
              .filter((b) => b.activo)
              .map((b) => {
                if (b.id === 'logo') {
                  return (
                    <div key={b.id} className="flex justify-center py-1">
                      {logoUrl ? (
                        <img
                          src={logoUrl}
                          alt="Logo en ticket"
                          className="max-h-10 max-w-28 object-contain grayscale contrast-200"
                        />
                      ) : (
                        <span className="border border-dashed border-line-strong px-2 py-0.5 text-[10px] text-ink-muted">
                          [LOGO COMERCIO]
                        </span>
                      )}
                    </div>
                  );
                }
                if (b.id === 'datos_comercio') {
                  return (
                    <div key={b.id} className="text-center">
                      <p className="text-[12px] font-bold">
                        {String(values['comercio.nombre'] ?? 'Mi Comercio C.A.')}
                      </p>
                      {String(values['comercio.rif'] ?? '') && (
                        <p className="text-ink-secondary">RIF: {String(values['comercio.rif'])}</p>
                      )}
                      {String(values['comercio.telefono'] ?? '') && (
                        <p className="text-ink-secondary">Tel: {String(values['comercio.telefono'])}</p>
                      )}
                    </div>
                  );
                }
                if (b.id === 'aviso_fiscal') {
                  return (
                    <div key={b.id} className="space-y-0.5 border-t border-dashed border-line-strong pt-1.5 tabular-nums">
                      <p className="text-center font-bold">DOCUMENTO NO FISCAL</p>
                      <p>Ticket: V-00000123</p>
                      <p>Fecha: 26/12/2026 06:45 p. m.</p>
                      <p>Tasa BCV: Bs. 52,1890</p>
                    </div>
                  );
                }
                if (b.id === 'vendedor') {
                  return <p key={b.id}>Vendedor: María González</p>;
                }
                if (b.id === 'cliente') {
                  return (
                    <p key={b.id} className="text-ink-secondary">
                      Cliente: Consumidor Final
                    </p>
                  );
                }
                if (b.id === 'items') {
                  return (
                    <div key={b.id} className="border-t border-dashed border-line-strong pt-1.5 tabular-nums">
                      <p className="font-semibold">Producto ejemplo (E)</p>
                      <div className="flex justify-between">
                        <span>6 x Bs. 52,19</span>
                        <span>Bs. 313,14</span>
                      </div>
                    </div>
                  );
                }
                if (b.id === 'ahorro_mayor') {
                  return (
                    <div key={b.id} className="flex justify-between font-semibold text-status-success tabular-nums">
                      <span>Ahorro Mayor (ref.):</span>
                      <span>Bs. 46,97</span>
                    </div>
                  );
                }
                if (b.id === 'totales') {
                  return (
                    <div key={b.id} className="border-t border-dashed border-line-strong pt-1.5 tabular-nums">
                      <div className="flex justify-between text-[12px] font-bold">
                        <span>TOTAL Bs.:</span>
                        <span>Bs. 313,14</span>
                      </div>
                      <div className="flex justify-between text-ink-secondary">
                        <span>Ref. USD:</span>
                        <span>$6.00</span>
                      </div>
                    </div>
                  );
                }
                if (b.id === 'pagos') {
                  return (
                    <div key={b.id} className="border-t border-dashed border-line-strong pt-1.5 tabular-nums">
                      <div className="flex justify-between">
                        <span>Pago Móvil [0102] #4589</span>
                        <span>Bs. 313,14</span>
                      </div>
                    </div>
                  );
                }
                if (b.id === 'garantias_categoria') {
                  return (
                    <div key={b.id} className="border-t border-dashed border-line-strong pt-1.5">
                      <p className="font-bold">GARANTIA</p>
                      <p className="text-ink-secondary">
                        {activeWarrantiesList[0] ?? 'Ejemplo: 30 días por defecto de fábrica.'}
                      </p>
                    </div>
                  );
                }
                if (b.id === 'qr') {
                  return (
                    <div key={b.id} className="flex flex-col items-center gap-1 border-t border-dashed border-line-strong pt-2">
                      {qrLabel && <p className="text-center text-[10px] font-semibold">{qrLabel}</p>}
                      {qrMatrix ? (
                        <svg
                          viewBox={`0 0 ${qrMatrix.size + 4} ${qrMatrix.size + 4}`}
                          className="h-24 w-24 bg-surface"
                          role="img"
                          aria-label={`Código QR de ${qrUrl}`}
                        >
                          {qrMatrix.modules.map((row, r) =>
                            row.map((dark, c) =>
                              dark ? (
                                <rect
                                  key={`${r}-${c}`}
                                  x={c + 2}
                                  y={r + 2}
                                  width="1"
                                  height="1"
                                  fill="currentColor"
                                />
                              ) : null,
                            ),
                          )}
                        </svg>
                      ) : (
                        <span className="border border-dashed border-line-strong px-2 py-1 text-[10px] text-ink-muted">
                          [Ingresa un enlace QR]
                        </span>
                      )}
                    </div>
                  );
                }
                if (b.id === 'pie_ticket') {
                  return (
                    <p
                      key={b.id}
                      className="border-t border-dashed border-line-strong pt-1.5 text-center text-ink-secondary"
                    >
                      {String(values['impresion.pie_ticket'] ?? '¡Gracias por su compra!')}
                    </p>
                  );
                }
                return null;
              })}
          </div>
        </aside>
      </div>
    </section>
  );
}
