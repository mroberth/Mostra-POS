import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Button,
  DataCard,
  DataTable,
  DocumentField,
  formatVePhoneDisplay,
  InputField,
  MetricCard,
  Modal,
  packVePhone,
  PhoneVeField,
  PlusIcon,
  ProductThumb,
  SearchIcon,
  SelectField,
  StatusBadge,
  TrashIcon,
  useToast,
  validateOptionalVePhone,
  type DataTableColumn,
  type DocumentType,
  type VePhonePrefix,
} from '../../design-system';
import { catalogApi, type CategoryItem, type ProductItem } from '../../shared/api/catalogApi';
import { ApiClientError, resolveMediaUrl } from '../../shared/api/client';
import {
  purchasesApi,
  type PurchaseSummaryItem,
  type SupplierItem,
} from '../../shared/api/purchasesApi';
import { decAdd, decIsPositive, decMul } from '../../shared/utils/decimal';
import {
  formatDateVE,
  formatQtyDisplay,
  parseFlexibleDecimalInput,
} from '../../shared/utils/localeVe';
import { formatUSD, formatVES } from '../../shared/utils/money';
import { GestionLayout } from './GestionLayout';
import { ProductSearchPicker } from './ProductSearchPicker';

interface DraftPurchaseLine {
  product: ProductItem;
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
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // Modal cargar compra
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [updateCost, setUpdateCost] = useState(true);
  const [draftLines, setDraftLines] = useState<DraftPurchaseLine[]>([]);
  const [savingPurchase, setSavingPurchase] = useState(false);

  // Modal proveedores
  const [suppliersModalOpen, setSuppliersModalOpen] = useState(false);
  const [supDocType, setSupDocType] = useState<DocumentType>('J');
  const [supDocNum, setSupDocNum] = useState('');
  const [supName, setSupName] = useState('');
  const [supPhonePrefix, setSupPhonePrefix] = useState<VePhonePrefix>('0412');
  const [supPhoneNum, setSupPhoneNum] = useState('');
  const [savingSupplier, setSavingSupplier] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [pRes, sRes, catRes] = await Promise.all([
        purchasesApi.listPurchases(),
        purchasesApi.listSuppliers('', false),
        catalogApi.listCategories(false),
      ]);
      setPurchases(pRes.data);
      setSuppliers(sRes.data);
      setCategories(catRes.data);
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

    if (draftLines.length === 0) {
      notify({ variant: 'error', title: 'Agrega al menos un producto a la factura' });
      return;
    }

    const parsedItems = [];
    for (const line of draftLines) {
      const qty = parseFlexibleDecimalInput(line.cantidad, 3);
      const cost = parseFlexibleDecimalInput(line.costo_unitario_usd, 4);
      if (qty === null || !decIsPositive(qty, 3) || cost === null) {
        notify({
          variant: 'error',
          title: `Revisa la cantidad y el costo de "${line.product.nombre}"`,
        });
        return;
      }
      parsedItems.push({
        producto_id: line.product.id,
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
      setDraftLines([]);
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
    const packedPhone = packVePhone(supPhonePrefix, supPhoneNum);
    const phoneErr = validateOptionalVePhone(packedPhone);
    if (phoneErr) {
      notify({ variant: 'error', title: phoneErr });
      return;
    }
    setSavingSupplier(true);
    try {
      await purchasesApi.createSupplier({
        tipo_documento: supDocType,
        numero_documento:
          supDocType === 'P'
            ? supDocNum.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
            : supDocNum.replace(/\D/g, ''),
        nombre: supName.trim(),
        telefono: packedPhone || null,
        activo: true,
      });
      setSupDocNum('');
      setSupName('');
      setSupPhoneNum('');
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

          <div className="space-y-3">
            <ProductSearchPicker
              selectedProduct={null}
              categories={categories}
              label="Agregar productos recibidos"
              autoFocus={false}
              onSelect={(product) => {
                if (!product) return;
                setDraftLines((prev) => {
                  const existingIdx = prev.findIndex((row) => row.product.id === product.id);
                  if (existingIdx !== -1) {
                    const currentQty =
                      parseFlexibleDecimalInput(prev[existingIdx].cantidad, 3) ?? '0';
                    const nextQty = decAdd(currentQty, '1', 3);
                    return prev.map((row, i) =>
                      i === existingIdx ? { ...row, cantidad: nextQty } : row,
                    );
                  }
                  return [
                    ...prev,
                    {
                      product,
                      cantidad: '1',
                      costo_unitario_usd: product.costo_usd ?? '',
                    },
                  ];
                });
              }}
            />

            {draftLines.length === 0 ? (
              <div className="rounded-[var(--radius-lg)] border border-dashed border-border-strong bg-canvas/60 px-4 py-5 text-center text-[13px] text-ink-muted">
                Busca o escanea productos arriba para ir agregándolos a la factura.
              </div>
            ) : (
              <div className="space-y-2">
                {draftLines.map((line, idx) => {
                  const qtyNum = parseFlexibleDecimalInput(line.cantidad, 3);
                  const costNum = parseFlexibleDecimalInput(line.costo_unitario_usd, 4);
                  const subtotal =
                    qtyNum !== null && costNum !== null ? decMul(qtyNum, costNum, 2) : '0.00';
                  return (
                    <div
                      key={line.product.id}
                      className="rounded-[var(--radius-lg)] border border-border-subtle bg-canvas p-3 grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_96px_124px_92px_36px] gap-2.5 items-end"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <ProductThumb
                          src={resolveMediaUrl(
                            line.product.ruta_imagen_miniatura ?? line.product.ruta_imagen_grande,
                          )}
                          alt={line.product.nombre}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-ink-primary truncate">
                            {line.product.nombre}
                          </p>
                          <p className="text-[11px] font-mono text-ink-muted truncate tabular-nums">
                            {line.product.sku} · Existencia: {formatQtyDisplay(line.product.stock_actual)}
                          </p>
                        </div>
                      </div>

                      <InputField
                        label="Cant."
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
                        label="Costo USD"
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
                      <div className="text-right pb-2">
                        <p className="text-[11px] text-ink-muted">Subtotal</p>
                        <p className="text-[13px] font-mono font-bold text-ink-primary tabular-nums">
                          {formatUSD(subtotal)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setDraftLines((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label={`Quitar ${line.product.nombre}`}
                        title="Quitar producto"
                        className="h-10 w-9 rounded-[var(--radius-sm)] inline-flex items-center justify-center text-ink-muted hover:bg-status-danger-bg hover:text-status-danger cursor-pointer"
                      >
                        <TrashIcon size={16} />
                      </button>
                    </div>
                  );
                })}

                <div className="flex items-center justify-between rounded-[var(--radius-md)] border border-border-subtle bg-surface px-4 py-2.5 text-[13px] tabular-nums">
                  <span className="font-medium text-ink-secondary">
                    Total estimado ({draftLines.length}{' '}
                    {draftLines.length === 1 ? 'producto' : 'productos'})
                  </span>
                  <span className="font-mono font-bold text-[15px] text-ink-primary">
                    {formatUSD(
                      draftLines.reduce((acc, row) => {
                        const q = parseFlexibleDecimalInput(row.cantidad, 3);
                        const c = parseFlexibleDecimalInput(row.costo_unitario_usd, 4);
                        if (q === null || c === null) return acc;
                        return decAdd(acc, decMul(q, c, 2), 2);
                      }, '0.00'),
                    )}
                  </span>
                </div>
              </div>
            )}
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
            <DocumentField
              docType={supDocType}
              docNumber={supDocNum}
              onDocTypeChange={setSupDocType}
              onDocNumberChange={setSupDocNum}
              docTypes={['J', 'G', 'V', 'E', 'P']}
              numberLabel="Número de documento / RIF"
              required
            />
            <InputField
              placeholder="Razón social / Nombre"
              value={supName}
              onChange={(e) => setSupName(e.target.value)}
            />
            <PhoneVeField
              prefix={supPhonePrefix}
              number={supPhoneNum}
              onPrefixChange={setSupPhonePrefix}
              onNumberChange={setSupPhoneNum}
              label="Teléfono (opcional)"
            />
            <div className="flex justify-end">
              <Button type="submit" variant="primary" loading={savingSupplier}>
                Guardar proveedor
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
                <span className="text-[12px] font-mono text-ink-secondary tabular-nums">
                  {formatVePhoneDisplay(s.telefono) || '—'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </Modal>
    </GestionLayout>
  );
}
