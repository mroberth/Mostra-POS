import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Button,
  DataCard,
  DataTable,
  InputField,
  Modal,
  PlusIcon,
  SelectField,
  StatusBadge,
  useToast,
  type DataTableColumn,
} from '../../design-system';
import { catalogApi, type ProductItem } from '../../shared/api/catalogApi';
import { ApiClientError } from '../../shared/api/client';
import {
  inventoryApi,
  type InventoryMovementItem,
  type InventoryMovementType,
  type WarehouseItem,
} from '../../shared/api/inventoryApi';
import { decCompare, decIsPositive } from '../../shared/utils/decimal';
import {
  formatDateTimeVE,
  formatQtyDisplay,
  parseFlexibleDecimalInput,
} from '../../shared/utils/localeVe';
import { GestionLayout } from './GestionLayout';

const MOVEMENT_META: Record<
  InventoryMovementType,
  { label: string; variant: 'info' | 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  venta: { label: 'Venta en caja', variant: 'info' },
  anulacion_venta: { label: 'Anulación', variant: 'warning' },
  entrada_compra: { label: 'Entrada por compra', variant: 'success' },
  entrada_manual: { label: 'Entrada manual', variant: 'success' },
  salida_manual: { label: 'Salida manual', variant: 'danger' },
  entrada_traspaso: { label: 'Traspaso (entrada)', variant: 'neutral' },
  salida_traspaso: { label: 'Traspaso (salida)', variant: 'neutral' },
  ajuste: { label: 'Ajuste de conteo', variant: 'warning' },
  devolucion_cliente: { label: 'Devolución cliente', variant: 'info' },
};

const PAGE_SIZE = 20;

/**
 * Movimientos de inventario (11-gestion-movimientos.png).
 * Historial en español cotidiano sin usar el tecnicismo contable.
 */
export function MovimientosPage() {
  const { notify } = useToast();
  const [warehouses, setWarehouses] = useState<WarehouseItem[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [rows, setRows] = useState<InventoryMovementItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [typeFilter, setTypeFilter] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('');
  const [page, setPage] = useState(0);

  // Modal registrar movimiento
  const [modalOpen, setModalOpen] = useState(false);
  const [productId, setProductId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [destWarehouseId, setDestWarehouseId] = useState('');
  const [movKind, setMovKind] = useState<
    'entrada_manual' | 'salida_manual' | 'ajuste' | 'traspaso'
  >('entrada_manual');
  const [qty, setQty] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void inventoryApi
      .listWarehouses(false, controller.signal)
      .then((res) => {
        setWarehouses(res.data);
        const def = res.data.find((w) => w.por_defecto) ?? res.data[0];
        if (def) setWarehouseId(String(def.id));
      })
      .catch(() => {});
    void catalogApi
      .listProducts({ activo: '1', limite: 200, signal: controller.signal })
      .then((res) => {
        setProducts(res.data.items);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const loadMovements = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await inventoryApi.listMovements({
          almacen_id: warehouseFilter ? Number(warehouseFilter) : undefined,
          tipo_movimiento: typeFilter || undefined,
          limite: PAGE_SIZE,
          desplazamiento: page * PAGE_SIZE,
          signal,
        });
        if (!signal?.aborted) {
          setRows(res.data.items);
          setTotal(res.data.total);
        }
      } catch (err) {
        if (signal?.aborted) return;
        setError(
          err instanceof Error
            ? err.message
            : 'No se pudieron cargar los movimientos de inventario.',
        );
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [warehouseFilter, typeFilter, page],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadMovements(controller.signal);
    return () => controller.abort();
  }, [loadMovements]);

  const handleSaveMovement = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;

    const cleanQty = parseFlexibleDecimalInput(qty, 3);
    if (!productId || !warehouseId) {
      setFormError('Selecciona el producto y el depósito.');
      return;
    }
    if (cleanQty === null || (movKind !== 'ajuste' && !decIsPositive(cleanQty, 3))) {
      setFormError('Ingresa una cantidad válida.');
      return;
    }
    if (movKind === 'traspaso' && (!destWarehouseId || destWarehouseId === warehouseId)) {
      setFormError('Selecciona un depósito destino distinto al de origen.');
      return;
    }

    setSaving(true);
    setFormError(null);

    try {
      if (movKind === 'traspaso') {
        await inventoryApi.transferStock({
          producto_id: Number(productId),
          almacen_origen_id: Number(warehouseId),
          almacen_destino_id: Number(destWarehouseId),
          cantidad: cleanQty,
          nota: note.trim() || undefined,
        });
      } else if (movKind === 'ajuste') {
        await inventoryApi.registerMovement({
          producto_id: Number(productId),
          almacen_id: Number(warehouseId),
          tipo_movimiento: 'ajuste',
          cantidad_contada: cleanQty,
          nota: note.trim() || undefined,
        });
      } else {
        await inventoryApi.registerMovement({
          producto_id: Number(productId),
          almacen_id: Number(warehouseId),
          tipo_movimiento: movKind,
          cantidad: cleanQty,
          nota: note.trim() || undefined,
        });
      }

      setModalOpen(false);
      setQty('');
      setNote('');
      notify({
        variant: 'success',
        title: 'Movimiento registrado',
        description: 'Las existencias fueron actualizadas al instante.',
      });
      void loadMovements();
    } catch (err) {
      setFormError(
        err instanceof ApiClientError ? err.message : 'No se pudo registrar el movimiento.',
      );
    } finally {
      setSaving(false);
    }
  };

  const columns: DataTableColumn<InventoryMovementItem>[] = [
    {
      key: 'fecha',
      header: 'Fecha / hora',
      render: (row) => (
        <span className="text-[12px] font-mono text-ink-secondary tabular-nums whitespace-nowrap">
          {formatDateTimeVE(row.creado_en)}
        </span>
      ),
    },
    {
      key: 'producto',
      header: 'Producto',
      render: (row) => (
        <div className="min-w-0">
          <p className="font-semibold text-ink-primary truncate max-w-[240px]">
            {row.producto_nombre}
          </p>
          <p className="text-[11px] font-mono text-ink-muted">{row.sku}</p>
        </div>
      ),
    },
    {
      key: 'tipo',
      header: 'Movimiento',
      render: (row) => {
        const meta = MOVEMENT_META[row.tipo_movimiento] ?? {
          label: row.tipo_movimiento,
          variant: 'neutral' as const,
        };
        return <StatusBadge variant={meta.variant}>{meta.label}</StatusBadge>;
      },
    },
    {
      key: 'variacion',
      header: 'Cant.',
      align: 'right',
      render: (row) => {
        const isPos = decCompare(row.variacion_cantidad, '0', 3) >= 0;
        return (
          <span
            className={[
              'font-mono font-bold tabular-nums',
              isPos ? 'text-status-success' : 'text-status-danger',
            ].join(' ')}
          >
            {isPos ? '+' : ''}
            {formatQtyDisplay(row.variacion_cantidad)}
          </span>
        );
      },
    },
    {
      key: 'saldo',
      header: 'Quedó en',
      render: (row) => {
        const balance = row.saldo_posterior;
        const isEmpty = decCompare(balance, '0', 3) <= 0;
        return isEmpty ? (
          <StatusBadge variant="danger" mono>
            {formatQtyDisplay(balance)} · Sin existencia
          </StatusBadge>
        ) : (
          <span className="font-mono font-semibold text-ink-primary tabular-nums">
            {formatQtyDisplay(balance)}
          </span>
        );
      },
    },
    {
      key: 'nota',
      header: 'Motivo / Referencia',
      render: (row) => (
        <span className="text-[13px] text-ink-secondary truncate max-w-[220px] block">
          {row.nota || (row.referencia_id ? `Ref. #${row.referencia_id}` : '—')}
        </span>
      ),
    },
    {
      key: 'responsable',
      header: 'Responsable',
      render: (row) => (
        <span className="text-[13px] text-ink-secondary whitespace-nowrap">
          {row.usuario_nombre}
        </span>
      ),
    },
  ];

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <GestionLayout
      title="Movimientos de inventario"
      subtitle="Historial de entradas, salidas, ajustes y traspasos de mercancía"
    >
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="w-[190px]">
              <SelectField
                aria-label="Filtrar por tipo de movimiento"
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value);
                  setPage(0);
                }}
              >
                <option value="">Tipo: Todos</option>
                <option value="venta">Venta en caja</option>
                <option value="entrada_compra">Entrada por compra</option>
                <option value="entrada_manual">Entrada manual</option>
                <option value="salida_manual">Salida manual</option>
                <option value="ajuste">Ajuste de conteo</option>
                <option value="anulacion_venta">Anulación</option>
                <option value="devolucion_cliente">Devolución cliente</option>
              </SelectField>
            </div>

            <div className="w-[210px]">
              <SelectField
                aria-label="Filtrar por depósito"
                value={warehouseFilter}
                onChange={(e) => {
                  setWarehouseFilter(e.target.value);
                  setPage(0);
                }}
              >
                <option value="">Depósito: Todos</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={String(w.id)}>
                    {w.nombre}
                  </option>
                ))}
              </SelectField>
            </div>
          </div>

          <Button
            variant="primary"
            size="md"
            leftIcon={<PlusIcon size={16} />}
            onClick={() => {
              setFormError(null);
              setModalOpen(true);
            }}
          >
            Registrar movimiento
          </Button>
        </div>

        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(r) => r.id}
          loading={loading}
          error={error}
          onRetry={() => void loadMovements()}
          emptyTitle="Sin movimientos todavía"
          emptyDescription="Las ventas, compras y ajustes que realices quedarán registrados aquí."
          renderMobileCard={(row) => {
            const meta = MOVEMENT_META[row.tipo_movimiento] ?? {
              label: row.tipo_movimiento,
              variant: 'neutral' as const,
            };
            return (
              <DataCard
                title={row.producto_nombre}
                subtitle={`${formatDateTimeVE(row.creado_en)} · ${row.usuario_nombre}`}
                badge={{ label: meta.label, variant: meta.variant }}
                facts={[
                  { label: 'Cant.', value: formatQtyDisplay(row.variacion_cantidad), mono: true },
                  { label: 'Quedó en', value: formatQtyDisplay(row.saldo_posterior), mono: true },
                ]}
              />
            );
          }}
        />

        <div className="flex flex-wrap items-center justify-between gap-3 text-[12px] text-ink-muted tabular-nums">
          <span>
            Mostrando {rows.length} de {total} movimientos
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              disabled={page <= 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              Anterior
            </Button>
            <span className="px-2 font-mono font-semibold text-ink-primary">
              {page + 1} / {totalPages}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={page + 1 >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            >
              Siguiente
            </Button>
          </div>
        </div>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Registrar movimiento de inventario"
        description="Ajusta existencias por entrada, salida, conteo físico o traspaso entre depósitos."
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" form="inv-mov-form" variant="primary" loading={saving}>
              Guardar movimiento
            </Button>
          </>
        }
      >
        <form id="inv-mov-form" onSubmit={(e) => void handleSaveMovement(e)} className="space-y-4">
          {formError && (
            <p
              role="alert"
              className="rounded-[var(--radius-md)] border border-status-danger-border bg-status-danger-bg px-3.5 py-2.5 text-[13px] font-medium text-status-danger"
            >
              {formError}
            </p>
          )}

          <SelectField
            label="Tipo de movimiento"
            value={movKind}
            onChange={(e) =>
              setMovKind(
                e.target.value as 'entrada_manual' | 'salida_manual' | 'ajuste' | 'traspaso',
              )
            }
          >
            <option value="entrada_manual">Entrada manual</option>
            <option value="salida_manual">Salida manual</option>
            <option value="ajuste">Ajuste de conteo (fijar existencia real)</option>
            <option value="traspaso">Traspaso entre depósitos</option>
          </SelectField>

          <SelectField
            label="Producto"
            required
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
          >
            <option value="">Selecciona un producto…</option>
            {products.map((p) => (
              <option key={p.id} value={String(p.id)}>
                {p.sku} · {p.nombre} (Existencia: {formatQtyDisplay(p.stock_actual)})
              </option>
            ))}
          </SelectField>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SelectField
              label={movKind === 'traspaso' ? 'Depósito origen' : 'Depósito'}
              required
              value={warehouseId}
              onChange={(e) => setWarehouseId(e.target.value)}
            >
              {warehouses.map((w) => (
                <option key={w.id} value={String(w.id)}>
                  {w.nombre}
                </option>
              ))}
            </SelectField>

            {movKind === 'traspaso' ? (
              <SelectField
                label="Depósito destino"
                required
                value={destWarehouseId}
                onChange={(e) => setDestWarehouseId(e.target.value)}
              >
                <option value="">Selecciona destino…</option>
                {warehouses
                  .filter((w) => String(w.id) !== warehouseId)
                  .map((w) => (
                    <option key={w.id} value={String(w.id)}>
                      {w.nombre}
                    </option>
                  ))}
              </SelectField>
            ) : (
              <InputField
                label={movKind === 'ajuste' ? 'Existencia contada' : 'Cantidad'}
                required
                mono
                inputMode="decimal"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
              />
            )}
          </div>

          {movKind === 'traspaso' && (
            <InputField
              label="Cantidad a traspasar"
              required
              mono
              inputMode="decimal"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
            />
          )}

          <InputField
            label="Motivo / Referencia"
            placeholder="ej. Empaque roto en depósito o conteo semanal"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </form>
      </Modal>
    </GestionLayout>
  );
}
