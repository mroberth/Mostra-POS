import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Button,
  DataCard,
  DataTable,
  InputField,
  MetricCard,
  Modal,
  PlusIcon,
  SearchIcon,
  SelectField,
  StatusBadge,
  TrashIcon,
  useToast,
  type DataTableColumn,
} from '../../design-system';
import { catalogApi, type ProductItem } from '../../shared/api/catalogApi';
import { ApiClientError } from '../../shared/api/client';
import {
  purchasesApi,
  type PurchaseSummaryItem,
  type SupplierItem,
} from '../../shared/api/purchasesApi';
import { decAdd, decIsPositive } from '../../shared/utils/decimal';
import { formatDateVE, parseFlexibleDecimalInput } from '../../shared/utils/localeVe';
import { formatUSD, formatVES } from '../../shared/utils/money';
import { GestionLayout } from './GestionLayout';

interface DraftPurchaseLine {
  producto_id: string;
  cantidad: string;
  costo_unitario_usd: string;
}

/**
 * Compras y proveedores (13-gestion-compras-proveedores.png).
 * Facturas de proveedor que suman existencias y actualizan costos unitarios.
 */
export function ComprasProveedoresPage() {
  const { notify } = useToast();
  const [purchases, setPurchases] = useState<PurchaseSummaryItem[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // Modal cargar compra
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [updateCost, setUpdateCost] = useState(true);
  const [draftLines, setDraftLines] = useState<DraftPurchaseLine[]>([
    { producto_id: '', cantidad: '1', costo_unitario_usd: '' },
  ]);
  const [savingPurchase, setSavingPurchase] = useState(false);

  // Modal proveedores
  const [suppliersModalOpen, setSuppliersModalOpen] = useState(false);
  const [supDocType, setSupDocType] = useState<'J' | 'G' | 'V' | 'E' | 'P'>('J');
  const [supDocNum, setSupDocNum] = useState('');
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [savingSupplier, setSavingSupplier] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [pRes, sRes, prodRes] = await Promise.all([
        purchasesApi.listPurchases(),
        purchasesApi.listSuppliers('', false),
        catalogApi.listProducts({ activo: '1', limite: 200 }),
      ]);
      setPurchases(pRes.data);
      setSuppliers(sRes.data);
      setProducts(prodRes.data.items);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudieron cargar las compras y proveedores.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredPurchases = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return purchases;
    return purchases.filter(
      (p) =>
        p.numero_factura_proveedor.toLowerCase().includes(q) ||
        p.proveedor_nombre.toLowerCase().includes(q) ||
        p.numero_compra.toLowerCase().includes(q),
    );
  }, [purchases, search]);

  const stats = useMemo(() => {
    let totalUsd = '0.00';
    let totalVes = '0.00';
    for (const p of purchases) {
      if (p.estado === 'registrada') {
        totalUsd = decAdd(totalUsd, p.total_usd, 2);
        totalVes = decAdd(totalVes, p.total_ves, 2);
      }
    }
    return {
      totalUsd,
      totalVes,
      suppliersCount: suppliers.length,
      lastDate: purchases[0] ? formatDateVE(purchases[0].fecha_factura) : '—',
    };
  }, [purchases, suppliers]);

  const handleCreatePurchase = async (event: FormEvent) => {
    event.preventDefault();
    if (savingPurchase) return;

    if (!supplierId || !invoiceNumber.trim()) {
      notify({ variant: 'error', title: 'Selecciona un proveedor e indica el N° de factura' });
      return;
    }

    const parsedItems = [];
    for (const line of draftLines) {
      const qty = parseFlexibleDecimalInput(line.cantidad, 3);
      const cost = parseFlexibleDecimalInput(line.costo_unitario_usd, 4);
      if (!line.producto_id || qty === null || !decIsPositive(qty, 3) || cost === null) {
        notify({ variant: 'error', title: 'Revisa los productos, cantidades y costos' });
        return;
      }
      parsedItems.push({
        producto_id: Number(line.producto_id),
        cantidad: qty,
        costo_unitario_usd: cost,
      });
    }

    setSavingPurchase(true);
    try {
      await purchasesApi.createPurchase({
        proveedor_id: Number(supplierId),
        numero_factura_proveedor: invoiceNumber.trim(),
        fecha_factura: invoiceDate,
        actualizar_costo: updateCost,
        items: parsedItems,
      });
      setPurchaseModalOpen(false);
      setInvoiceNumber('');
      setDraftLines([{ producto_id: '', cantidad: '1', costo_unitario_usd: '' }]);
      notify({
        variant: 'success',
        title: 'Compra registrada',
        description: 'Las existencias y costos se actualizaron al instante.',
      });
      void loadData();
    } catch (err) {
      notify({
        variant: 'error',
        title: 'No se pudo cargar la compra',
        description: err instanceof ApiClientError ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setSavingPurchase(false);
    }
  };

  const handleCreateSupplier = async (event: FormEvent) => {
    event.preventDefault();
    if (savingSupplier) return;
    if (!supDocNum.trim() || !supName.trim()) {
      notify({ variant: 'error', title: 'RIF/documento y nombre son obligatorios' });
      return;
    }
    setSavingSupplier(true);
    try {
      await purchasesApi.createSupplier({
        tipo_documento: supDocType,
        numero_documento: supDocNum.replace(/\D/g, ''),
        nombre: supName.trim(),
        telefono: supPhone.trim() || null,
        activo: true,
      });
      setSupDocNum('');
      setSupName('');
      setSupPhone('');
      notify({ variant: 'success', title: 'Proveedor guardado' });
      void loadData();
    } catch (err) {
      notify({
        variant: 'error',
        title: 'No se pudo guardar el proveedor',
        description: err instanceof ApiClientError ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setSavingSupplier(false);
    }
  };

  const columns: DataTableColumn<PurchaseSummaryItem>[] = [
    {
      key: 'factura',
      header: 'N° Factura',
      render: (row) => (
        <span className="font-mono font-bold text-ink-primary">
          #{row.numero_factura_proveedor}
        </span>
      ),
    },
    {
      key: 'proveedor',
      header: 'Proveedor / RIF',
      render: (row) => (
        <div className="min-w-0">
          <p className="font-semibold text-ink-primary truncate">{row.proveedor_nombre}</p>
          <p className="text-[12px] font-mono text-ink-muted">
            {row.proveedor_tipo_documento}-{row.proveedor_numero_documento}
          </p>
        </div>
      ),
    },
    {
      key: 'fecha',
      header: 'Fecha',
      render: (row) => (
        <span className="font-mono text-[13px] text-ink-secondary tabular-nums">
          {formatDateVE(row.fecha_factura)}
        </span>
      ),
    },
    {
      key: 'deposito',
      header: 'Depósito',
      render: (row) => (
        <span className="text-[13px] text-ink-secondary">{row.almacen_nombre}</span>
      ),
    },
    {
      key: 'total',
      header: 'Total ($ / Bs.)',
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums whitespace-nowrap">
          <strong className="text-ink-primary">{formatUSD(row.total_usd)}</strong>{' '}
          <span className="text-[12px] text-ink-muted">({formatVES(row.total_ves)})</span>
        </span>
      ),
    },
    {
      key: 'estado',
      header: 'Estado',
      align: 'right',
      render: (row) => (
        <StatusBadge variant={row.estado === 'registrada' ? 'success' : 'danger'}>
          {row.estado === 'registrada' ? 'Registrada' : 'Anulada'}
        </StatusBadge>
      ),
    },
  ];

  return (
    <GestionLayout
      title="Compras y proveedores"
      subtitle="Facturas de proveedores que suman mercancía y actualizan costos"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <MetricCard
            title="Compras registradas"
            value={formatUSD(stats.totalUsd)}
            subtitle={formatVES(stats.totalVes)}
          />
          <MetricCard
            title="Proveedores activos"
            value={String(stats.suppliersCount)}
            subtitle="Registrados en el directorio"
          />
          <MetricCard
            title="Última recepción"
            value={stats.lastDate}
            subtitle="Existencias actualizadas al instante"
          />
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="w-full sm:w-[290px]">
            <InputField
              placeholder="Buscar factura o proveedor…"
              leftAdornment={<SearchIcon size={16} />}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <Button variant="secondary" size="md" onClick={() => setSuppliersModalOpen(true)}>
              Proveedores ({suppliers.length})
            </Button>
            <Button
              variant="primary"
              size="md"
              leftIcon={<PlusIcon size={16} />}
              onClick={() => setPurchaseModalOpen(true)}
            >
              Cargar compra
            </Button>
          </div>
        </div>

        <DataTable
          columns={columns}
          rows={filteredPurchases}
          rowKey={(r) => r.id}
          loading={loading}
          error={error}
          onRetry={() => void loadData()}
          emptyTitle="Aún no hay compras cargadas"
          emptyDescription="Registra facturas de proveedor para sumar mercancía automáticamente."
          renderMobileCard={(row) => (
            <DataCard
              title={row.proveedor_nombre}
              subtitle={`Factura #${row.numero_factura_proveedor} · ${formatDateVE(row.fecha_factura)}`}
              badge={{
                label: row.estado === 'registrada' ? 'Registrada' : 'Anulada',
                variant: row.estado === 'registrada' ? 'success' : 'danger',
              }}
              facts={[
                { label: 'Total USD', value: formatUSD(row.total_usd), mono: true },
                { label: 'Total Bs.', value: formatVES(row.total_ves), mono: true },
              ]}
            />
          )}
        />
      </div>

      {/* Modal cargar compra */}
      <Modal
        open={purchaseModalOpen}
        onClose={() => setPurchaseModalOpen(false)}
        title="Cargar factura de compra"
        description="Cada producto sumará existencia y opcionalmente actualizará su costo unitario."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPurchaseModalOpen(false)}>
              Cancelar
            </Button>
            <Button
              type="submit"
              form="purchase-form"
              variant="primary"
              loading={savingPurchase}
            >
              Registrar compra
            </Button>
          </>
        }
      >
        <form id="purchase-form" onSubmit={(e) => void handleCreatePurchase(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <SelectField
              label="Proveedor"
              required
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
            >
              <option value="">Selecciona…</option>
              {suppliers.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.nombre}
                </option>
              ))}
            </SelectField>
            <InputField
              label="N° Factura"
              required
              mono
              value={invoiceNumber}
              onChange={(e) => setInvoiceNumber(e.target.value)}
            />
            <InputField
              label="Fecha factura"
              type="date"
              required
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-bold text-ink-primary">Productos recibidos</p>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<PlusIcon size={14} />}
                onClick={() =>
                  setDraftLines((prev) => [
                    ...prev,
                    { producto_id: '', cantidad: '1', costo_unitario_usd: '' },
                  ])
                }
              >
                Agregar fila
              </Button>
            </div>

            {draftLines.map((line, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 sm:grid-cols-[1fr_100px_130px_36px] gap-2 items-end"
              >
                <SelectField
                  label={idx === 0 ? 'Producto' : undefined}
                  value={line.producto_id}
                  onChange={(e) =>
                    setDraftLines((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, producto_id: e.target.value } : row,
                      ),
                    )
                  }
                >
                  <option value="">Selecciona…</option>
                  {products.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.sku} · {p.nombre}
                    </option>
                  ))}
                </SelectField>
                <InputField
                  label={idx === 0 ? 'Cant.' : undefined}
                  mono
                  inputMode="decimal"
                  value={line.cantidad}
                  onChange={(e) =>
                    setDraftLines((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, cantidad: e.target.value } : row,
                      ),
                    )
                  }
                />
                <InputField
                  label={idx === 0 ? 'Costo USD c/u' : undefined}
                  mono
                  inputMode="decimal"
                  value={line.costo_unitario_usd}
                  onChange={(e) =>
                    setDraftLines((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, costo_unitario_usd: e.target.value } : row,
                      ),
                    )
                  }
                />
                <button
                  type="button"
                  disabled={draftLines.length <= 1}
                  onClick={() =>
                    setDraftLines((prev) => prev.filter((_, i) => i !== idx))
                  }
                  aria-label="Quitar fila"
                  className="h-10 w-9 rounded-[var(--radius-sm)] inline-flex items-center justify-center text-ink-muted hover:bg-status-danger-bg hover:text-status-danger disabled:opacity-35 cursor-pointer"
                >
                  <TrashIcon size={16} />
                </button>
              </div>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 text-[13px] cursor-pointer">
            <input
              type="checkbox"
              checked={updateCost}
              onChange={(e) => setUpdateCost(e.target.checked)}
            />
            <span>Actualizar costo unitario USD de cada producto</span>
          </label>
        </form>
      </Modal>

      {/* Modal directorio de proveedores */}
      <Modal
        open={suppliersModalOpen}
        onClose={() => setSuppliersModalOpen(false)}
        title="Proveedores"
        size="md"
        footer={
          <Button variant="secondary" onClick={() => setSuppliersModalOpen(false)}>
            Cerrar
          </Button>
        }
      >
        <div className="space-y-5">
          <form
            onSubmit={(e) => void handleCreateSupplier(e)}
            className="rounded-[var(--radius-lg)] border border-border-subtle bg-canvas p-4 space-y-3"
          >
            <p className="text-[13px] font-bold text-ink-primary">Nuevo proveedor</p>
            <div className="grid grid-cols-[90px_1fr] gap-2.5">
              <SelectField
                value={supDocType}
                onChange={(e) =>
                  setSupDocType(e.target.value as 'J' | 'G' | 'V' | 'E' | 'P')
                }
              >
                <option value="J">J</option>
                <option value="G">G</option>
                <option value="V">V</option>
                <option value="E">E</option>
                <option value="P">P</option>
              </SelectField>
              <InputField
                placeholder="Número RIF"
                mono
                value={supDocNum}
                onChange={(e) => setSupDocNum(e.target.value)}
              />
            </div>
            <InputField
              placeholder="Razón social / Nombre"
              value={supName}
              onChange={(e) => setSupName(e.target.value)}
            />
            <div className="flex gap-2.5">
              <div className="flex-1">
                <InputField
                  placeholder="Teléfono (opcional)"
                  mono
                  value={supPhone}
                  onChange={(e) => setSupPhone(e.target.value)}
                />
              </div>
              <Button type="submit" variant="primary" loading={savingSupplier}>
                Guardar
              </Button>
            </div>
          </form>

          <ul className="divide-y divide-border-subtle rounded-[var(--radius-lg)] border border-border-subtle overflow-hidden">
            {suppliers.map((s) => (
              <li key={s.id} className="px-4 py-2.5 flex items-center justify-between gap-3 bg-surface">
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-ink-primary truncate">{s.nombre}</p>
                  <p className="text-[12px] font-mono text-ink-muted">{s.documento_completo}</p>
                </div>
                <span className="text-[12px] font-mono text-ink-secondary">
                  {s.telefono || '—'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </Modal>
    </GestionLayout>
  );
}
