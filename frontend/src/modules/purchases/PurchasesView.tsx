import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ApiClientError } from '../../shared/api/client';
import {
  Button,
  FormModal,
  InputField,
  PlusIcon,
  ScreenHeader,
  SelectField,
  StateView,
  StatusBadge,
  TrashIcon,
  useToast,
} from '../../shared/components';
import { formatUSD, formatVES } from '../../shared/utils/money';
import { catalogApi } from '../catalog/catalogApi';
import type { ProductItem } from '../catalog/types';
import {
  purchasesApi,
  type PurchaseSummaryItem,
  type SupplierItem,
} from './purchasesApi';

export interface PurchasesViewProps {
  canManageSuppliers: boolean;
  canManagePurchases: boolean;
}

type SubTab = 'proveedores' | 'compras';

export function PurchasesView({ canManageSuppliers, canManagePurchases }: PurchasesViewProps) {
  const { showToast } = useToast();
  const [tab, setTab] = useState<SubTab>(canManagePurchases ? 'compras' : 'proveedores');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [purchases, setPurchases] = useState<PurchaseSummaryItem[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);

  // Modal proveedor
  const [supOpen, setSupOpen] = useState(false);
  const [supDocType, setSupDocType] = useState('J');
  const [supDocNumber, setSupDocNumber] = useState('');
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [savingSup, setSavingSup] = useState(false);

  const supDocError = (() => {
    const clean = supDocNumber.trim();
    if (clean === '') return null;
    if (/[^0-9]/.test(clean)) return 'Usa solo dígitos, sin guiones ni espacios.';
    if (clean.length < 5) return 'Ingresa al menos 5 dígitos.';
    const dup = suppliers.find(
      (s) => s.tipo_documento === supDocType && s.numero_documento === clean,
    );
    if (dup) return `Ya existe "${dup.nombre}" con ese documento.`;
    return null;
  })();
  const supNameError = supName.trim().length > 160 ? 'Máximo 160 caracteres.' : null;
  const supFormInvalid = Boolean(
    supDocError || supNameError || supDocNumber.trim().length < 5 || supName.trim() === '',
  );

  // Modal compra
  const [buyOpen, setBuyOpen] = useState(false);
  const [buySupplierId, setBuySupplierId] = useState('');
  const [buyInvoice, setBuyInvoice] = useState('');
  const [buyControl, setBuyControl] = useState('');
  const [buyDate, setBuyDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [buyUpdateCost, setBuyUpdateCost] = useState(true);
  const [buyDetalMarkup, setBuyDetalMarkup] = useState('');
  const [buyMayorMarkup, setBuyMayorMarkup] = useState('');
  const [buyLines, setBuyLines] = useState<Array<{ producto_id: string; cantidad: string; costo_unitario_usd: string }>>([]);
  const [savingBuy, setSavingBuy] = useState(false);

  const buyLineErrors = buyLines.map((line) => {
    const qtyRaw = line.cantidad.trim().replace(',', '.');
    const costRaw = line.costo_unitario_usd.trim().replace(',', '.');
    return {
      cantidad:
        qtyRaw !== '' && (!/^\d+(\.\d{1,3})?$/.test(qtyRaw) || Number(qtyRaw) <= 0)
          ? 'Mayor a 0'
          : null,
      costo:
        costRaw !== '' && (!/^\d+(\.\d{1,4})?$/.test(costRaw) || Number(costRaw) <= 0)
          ? 'Mayor a 0'
          : null,
    };
  });
  const buyDetalMarkupError =
    buyDetalMarkup.trim() !== '' &&
    (!/^\d+(\.\d{1,2})?$/.test(buyDetalMarkup.trim().replace(',', '.')) ||
      Number(buyDetalMarkup.trim().replace(',', '.')) > 1000)
      ? 'Usa un porcentaje entre 0 y 1000.'
      : null;
  const buyMayorMarkupError =
    buyMayorMarkup.trim() !== '' &&
    (!/^\d+(\.\d{1,2})?$/.test(buyMayorMarkup.trim().replace(',', '.')) ||
      Number(buyMayorMarkup.trim().replace(',', '.')) > 1000)
      ? 'Usa un porcentaje entre 0 y 1000.'
      : null;
  const buyFormInvalid =
    buyLines.length === 0 ||
    !buySupplierId ||
    buyDetalMarkupError !== null ||
    buyMayorMarkupError !== null ||
    buyLineErrors.some((e) => e.cantidad !== null || e.costo !== null) ||
    buyLines.some((l) => !l.cantidad.trim() || !l.costo_unitario_usd.trim());

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [supRes, buyRes, prodRes] = await Promise.all([
        canManageSuppliers ? purchasesApi.listSuppliers() : Promise.resolve({ data: [] as SupplierItem[] }),
        canManagePurchases ? purchasesApi.listPurchases() : Promise.resolve({ data: [] as PurchaseSummaryItem[] }),
        canManagePurchases ? catalogApi.listProducts({ limite: 200, activo: '1' }) : Promise.resolve({ data: { items: [] as ProductItem[] } }),
      ]);
      setSuppliers(supRes.data);
      setPurchases(buyRes.data);
      setProducts(prodRes.data.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Error cargando compras y proveedores.');
    } finally {
      setLoading(false);
    }
  }, [canManageSuppliers, canManagePurchases]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveSupplier = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSavingSup(true);
    try {
      await purchasesApi.createSupplier({
        tipo_documento: supDocType,
        numero_documento: supDocNumber.trim(),
        nombre: supName.trim(),
        telefono: supPhone.trim() || null,
      });
      showToast('Proveedor registrado', 'success');
      setSupOpen(false);
      setSupDocNumber('');
      setSupName('');
      setSupPhone('');
      await loadData();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : 'No se pudo guardar el proveedor.', 'error');
    } finally {
      setSavingSup(false);
    }
  };

  const handleSavePurchase = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSavingBuy(true);
    try {
      await purchasesApi.createPurchase({
        proveedor_id: Number(buySupplierId),
        numero_factura_proveedor: buyInvoice.trim(),
        numero_control_proveedor: buyControl.trim() || null,
        fecha_factura: buyDate,
        actualizar_costo: buyUpdateCost,
        recargo_detal_porcentaje: buyDetalMarkup.trim() || undefined,
        recargo_mayor_porcentaje: buyMayorMarkup.trim() || undefined,
        items: buyLines.map((l) => ({
          producto_id: Number(l.producto_id),
          cantidad: l.cantidad,
          costo_unitario_usd: l.costo_unitario_usd,
        })),
      });
      showToast('Compra registrada e inventario actualizado', 'success');
      setBuyOpen(false);
      setBuyInvoice('');
      setBuyControl('');
      setBuyLines([]);
      await loadData();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : 'No se pudo registrar la compra.', 'error');
    } finally {
      setSavingBuy(false);
    }
  };

  const subTabs = [
    ...(canManagePurchases ? [{ id: 'compras', label: 'Facturas de compra' }] : []),
    ...(canManageSuppliers ? [{ id: 'proveedores', label: 'Proveedores' }] : []),
  ];

  return (
    <div className="flex flex-col gap-5">
      <ScreenHeader
        title="Proveedores y compras"
        subtitle="Carga facturas vinculadas a entrada_compra en Kardex, actualiza costos USD y recalcula precios Detal/Mayor."
        subTabs={subTabs}
        activeSubTab={tab}
        onSelectSubTab={(id) => setTab(id as SubTab)}
        action={
          tab === 'compras' && canManagePurchases ? (
            <Button
              variant="primary"
              size="md"
              className="min-h-[44px]"
              leftIcon={<PlusIcon size={16} />}
              onClick={() => {
                setBuySupplierId(suppliers[0] ? String(suppliers[0].id) : '');
                setBuyLines(
                  products[0]
                    ? [{ producto_id: String(products[0].id), cantidad: '1', costo_unitario_usd: '1.0000' }]
                    : [],
                );
                setBuyOpen(true);
              }}
            >
              Registrar compra
            </Button>
          ) : tab === 'proveedores' && canManageSuppliers ? (
            <Button
              variant="primary"
              size="md"
              className="min-h-[44px]"
              leftIcon={<PlusIcon size={16} />}
              onClick={() => setSupOpen(true)}
            >
              Nuevo proveedor
            </Button>
          ) : undefined
        }
      />

      {loading ? (
        <StateView kind="loading" title="Cargando módulo" skeletonLines={3} />
      ) : error ? (
        <StateView kind="error" title="Error" description={error} actionLabel="Reintentar" onAction={() => void loadData()} />
      ) : tab === 'compras' ? (
        purchases.length === 0 ? (
          <StateView kind="empty" title="Sin compras registradas" description="Registra la primera factura de compra para ingresar mercancía al Kardex." />
        ) : (
          <section className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-line-subtle bg-subtle font-semibold text-ink-secondary">
                    <th className="px-4 py-3">Compra</th>
                    <th className="px-4 py-3">Factura Prov.</th>
                    <th className="px-4 py-3">Proveedor</th>
                    <th className="px-4 py-3">Fecha</th>
                    <th className="px-4 py-3 text-right">Total USD</th>
                    <th className="px-4 py-3 text-right">Total Bs</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {purchases.map((co) => (
                    <tr key={co.id} className="h-12 hover:bg-canvas">
                      <td className="px-4 py-2 font-mono font-semibold text-ink-primary">{co.numero_compra}</td>
                      <td className="px-4 py-2 font-mono text-ink-secondary">{co.numero_factura_proveedor}</td>
                      <td className="px-4 py-2">{co.proveedor_nombre}</td>
                      <td className="px-4 py-2 tabular-nums text-ink-secondary">{co.fecha_factura}</td>
                      <td className="px-4 py-2 text-right font-semibold tabular-nums">{formatUSD(co.total_usd)}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-ink-secondary">{formatVES(co.total_ves)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )
      ) : suppliers.length === 0 ? (
        <StateView kind="empty" title="Sin proveedores" description="Agrega tus proveedores para cargar facturas de compra y llevar costos actualizados." />
      ) : (
        <section className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-line-subtle bg-subtle font-semibold text-ink-secondary">
                  <th className="px-4 py-3">RIF / Documento</th>
                  <th className="px-4 py-3">Razón social</th>
                  <th className="px-4 py-3">Teléfono</th>
                  <th className="px-4 py-3">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {suppliers.map((s) => (
                  <tr key={s.id} className="h-12 hover:bg-canvas">
                    <td className="px-4 py-2 font-mono font-semibold text-ink-primary">{s.documento_completo}</td>
                    <td className="px-4 py-2 font-semibold">{s.nombre}</td>
                    <td className="px-4 py-2 tabular-nums text-ink-secondary">{s.telefono || '—'}</td>
                    <td className="px-4 py-2">
                      <StatusBadge variant={s.activo ? 'success' : 'neutral'}>
                        {s.activo ? 'Activo' : 'Inactivo'}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Modal Nuevo Proveedor */}
      <FormModal
        isOpen={supOpen}
        title="Nuevo proveedor"
        subtitle="Datos fiscales y contacto del proveedor."
        onClose={() => setSupOpen(false)}
        onSubmit={(e) => void handleSaveSupplier(e)}
        submitLabel="Guardar proveedor"
        isSubmitting={savingSup}
        submitDisabled={supFormInvalid}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <SelectField
            label="Tipo"
            value={supDocType}
            onChange={(e) => setSupDocType(e.target.value)}
            options={[
              { value: 'J', label: 'J' },
              { value: 'G', label: 'G' },
              { value: 'V', label: 'V' },
              { value: 'E', label: 'E' },
            ]}
          />
          <div className="sm:col-span-2">
            <InputField
              label="Número RIF / CI"
              value={supDocNumber}
              onChange={(e) => setSupDocNumber(e.target.value.replace(/[\s-]+/g, ''))}
              error={supDocError}
              hint="Solo dígitos, sin guiones"
              placeholder="312345678"
            />
          </div>
        </div>
        <InputField
          label="Razón social"
          value={supName}
          onChange={(e) => setSupName(e.target.value)}
          error={supNameError}
          placeholder="Distribuidora Lara C.A."
        />
        <InputField label="Teléfono" value={supPhone} onChange={(e) => setSupPhone(e.target.value)} placeholder="+58 412-0000000" />
      </FormModal>

      {/* Modal Registrar Compra */}
      <FormModal
        isOpen={buyOpen}
        title="Registrar factura de compra"
        subtitle="Crea entrada_compra en Kardex y actualiza costo USD."
        onClose={() => setBuyOpen(false)}
        onSubmit={(e) => void handleSavePurchase(e)}
        submitLabel="Guardar compra"
        isSubmitting={savingBuy}
        submitDisabled={buyFormInvalid}
      >
        <SelectField
          label="Proveedor"
          value={buySupplierId}
          onChange={(e) => setBuySupplierId(e.target.value)}
          options={suppliers.map((s) => ({ value: String(s.id), label: `${s.nombre} (${s.documento_completo})` }))}
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <InputField label="Nro. factura" value={buyInvoice} onChange={(e) => setBuyInvoice(e.target.value)} />
          <InputField label="Nro. control" value={buyControl} onChange={(e) => setBuyControl(e.target.value)} />
          <InputField label="Fecha" type="date" value={buyDate} onChange={(e) => setBuyDate(e.target.value)} />
        </div>

        <div className="space-y-2 border-t border-line-subtle pt-3">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-bold text-ink-primary">Productos recibidos</span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={<PlusIcon size={16} />}
              onClick={() =>
                setBuyLines((prev) => [
                  ...prev,
                  { producto_id: products[0] ? String(products[0].id) : '', cantidad: '1', costo_unitario_usd: '1.0000' },
                ])
              }
            >
              Agregar línea
            </Button>
          </div>
          {buyLines.map((line, idx) => (
            <div key={idx} className="grid grid-cols-12 items-end gap-2 rounded-md border border-line-subtle bg-canvas p-2">
              <div className="col-span-6">
                <SelectField
                  label="Producto"
                  value={line.producto_id}
                  onChange={(e) =>
                    setBuyLines((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, producto_id: e.target.value } : row)),
                    )
                  }
                  options={products.map((p) => ({ value: String(p.id), label: p.nombre }))}
                />
              </div>
              <div className="col-span-2">
                <InputField
                  label="Cant."
                  inputMode="decimal"
                  tabular
                  value={line.cantidad}
                  error={buyLineErrors[idx]?.cantidad ?? null}
                  onChange={(e) =>
                    setBuyLines((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, cantidad: e.target.value } : row)),
                    )
                  }
                />
              </div>
              <div className="col-span-3">
                <InputField
                  label="Costo $"
                  inputMode="decimal"
                  tabular
                  value={line.costo_unitario_usd}
                  error={buyLineErrors[idx]?.costo ?? null}
                  onChange={(e) =>
                    setBuyLines((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, costo_unitario_usd: e.target.value } : row)),
                    )
                  }
                />
              </div>
              <div className="col-span-1 flex justify-end">
                <button
                  type="button"
                  aria-label="Quitar línea"
                  onClick={() => setBuyLines((prev) => prev.filter((_, i) => i !== idx))}
                  className="inline-flex h-11 w-9 cursor-pointer items-center justify-center rounded-md text-ink-secondary hover:bg-status-danger-bg hover:text-status-danger"
                >
                  <TrashIcon size={16} />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-2 border-t border-line-subtle pt-3">
          <label className="flex min-h-[38px] cursor-pointer items-center gap-2 text-[13px]">
            <input type="checkbox" checked={buyUpdateCost} onChange={(e) => setBuyUpdateCost(e.target.checked)} className="h-4 w-4" />
            <span>Actualizar costo USD de cada producto</span>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <InputField
              label="Recargo Detal % (opc.)"
              inputMode="decimal"
              tabular
              value={buyDetalMarkup}
              error={buyDetalMarkupError}
              onChange={(e) => setBuyDetalMarkup(e.target.value)}
              placeholder="Ej. 30"
            />
            <InputField
              label="Recargo Mayor % (opc.)"
              inputMode="decimal"
              tabular
              value={buyMayorMarkup}
              error={buyMayorMarkupError}
              onChange={(e) => setBuyMayorMarkup(e.target.value)}
              placeholder="Ej. 15"
            />
          </div>
        </div>
      </FormModal>
    </div>
  );
}
