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
  useToast,
  type DataTableColumn,
} from '../../design-system';
import { ApiClientError } from '../../shared/api/client';
import { customersApi, type CustomerItem } from '../../shared/api/customersApi';
import {
  receivablesApi,
  type ReceivableItem,
} from '../../shared/api/receivablesApi';
import { settingsApi } from '../../shared/api/settingsApi';
import { useLiveSync } from '../../shared/hooks/useLiveSync';
import { decAdd, decIsPositive, decSub, decToVes } from '../../shared/utils/decimal';
import { formatDateVE, parseFlexibleDecimalInput } from '../../shared/utils/localeVe';
import { formatUSD, formatVES } from '../../shared/utils/money';
import { GestionLayout } from './GestionLayout';

function getDueStatus(item: ReceivableItem): {
  label: string;
  variant: 'success' | 'warning' | 'danger' | 'neutral';
  overdue: boolean;
} {
  if (item.estado === 'pagada') return { label: 'Pagada', variant: 'success', overdue: false };
  if (item.estado === 'anulada') return { label: 'Anulada', variant: 'neutral', overdue: false };

  const today = new Date().toISOString().slice(0, 10);
  if (item.fecha_vencimiento < today) {
    return { label: 'Vencido', variant: 'danger', overdue: true };
  }
  if (item.fecha_vencimiento === today) {
    return { label: 'Por vencer hoy', variant: 'warning', overdue: false };
  }
  return { label: 'Al día', variant: 'success', overdue: false };
}

/**
 * Créditos y abonos (12-gestion-creditos-abonos.png).
 * Saldos indexados en USD, conversión automática a tasa BCV del día y modal Cobrar abono.
 */
export function CreditosAbonosPage() {
  const { notify } = useToast();
  const liveSync = useLiveSync({ mode: 'gestion' });

  const [items, setItems] = useState<ReceivableItem[]>([]);
  const [customers, setCustomers] = useState<CustomerItem[]>([]);
  const [bcvRate, setBcvRate] = useState<string>('1.0000');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Modal cobrar abono
  const [activeAccount, setActiveAccount] = useState<ReceivableItem | null>(null);
  const [payMethod, setPayMethod] = useState('efectivo_usd');
  const [payCurrency, setPayCurrency] = useState<'USD' | 'VES'>('USD');
  const [payAmount, setPayAmount] = useState('');
  const [payRef, setPayRef] = useState('');
  const [paying, setPaying] = useState(false);

  // Modal nuevo crédito
  const [createOpen, setCreateOpen] = useState(false);
  const [newCustomerId, setNewCustomerId] = useState('');
  const [newAmountUsd, setNewAmountUsd] = useState('');
  const [newDueDate, setNewDueDate] = useState('');
  const [newConcept, setNewConcept] = useState('');
  const [creating, setCreating] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [recRes, custRes, rateRes] = await Promise.all([
        receivablesApi.list({ estado: statusFilter || undefined }),
        customersApi.list({ activo: '1', limite: 200 }),
        settingsApi.getActiveRate(),
      ]);
      setItems(recRes.data);
      setCustomers(custRes.data.items);
      if (rateRes.data?.tasa_ves) {
        setBcvRate(rateRes.data.tasa_ves);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudieron cargar los créditos y abonos.',
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const effectiveRate = liveSync.pulse?.tasa_bcv?.tasa_ves ?? bcvRate;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.cliente_nombre.toLowerCase().includes(q) ||
        i.cliente_documento.toLowerCase().includes(q) ||
        i.numero_cuenta.toLowerCase().includes(q),
    );
  }, [items, search]);

  const stats = useMemo(() => {
    let totalDue = '0.00';
    let overdueDue = '0.00';
    let clientsWithDebt = new Set<number>();
    let dueTodayCount = 0;
    const today = new Date().toISOString().slice(0, 10);

    for (const item of items) {
      if (item.estado === 'pendiente' || item.estado === 'parcial') {
        totalDue = decAdd(totalDue, item.saldo_pendiente_usd, 2);
        clientsWithDebt.add(item.cliente_id);
        if (item.fecha_vencimiento < today) {
          overdueDue = decAdd(overdueDue, item.saldo_pendiente_usd, 2);
        } else if (item.fecha_vencimiento === today) {
          dueTodayCount += 1;
        }
      }
    }
    return {
      totalDue,
      overdueDue,
      clientsCount: clientsWithDebt.size,
      dueTodayCount,
    };
  }, [items]);

  const openPayModal = (item: ReceivableItem) => {
    setActiveAccount(item);
    setPayMethod('efectivo_usd');
    setPayCurrency('USD');
    setPayAmount(item.saldo_pendiente_usd);
    setPayRef('');
  };

  const handleRegisterPayment = async (event: FormEvent) => {
    event.preventDefault();
    if (!activeAccount || paying) return;
    const clean = parseFlexibleDecimalInput(payAmount, 2);
    if (clean === null || !decIsPositive(clean, 2)) {
      notify({ variant: 'error', title: 'Ingresa un monto de abono válido' });
      return;
    }
    setPaying(true);
    try {
      await receivablesApi.registerPayment(activeAccount.id, {
        metodo_pago: payMethod,
        moneda: payCurrency,
        monto: clean,
        referencia: payRef.trim() || null,
      });
      setActiveAccount(null);
      notify({
        variant: 'success',
        title: 'Abono registrado',
        description: `Saldo actualizado a tasa BCV del día.`,
      });
      void loadData();
    } catch (err) {
      notify({
        variant: 'error',
        title: 'No se pudo registrar el abono',
        description: err instanceof ApiClientError ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setPaying(false);
    }
  };

  const handleCreateReceivable = async (event: FormEvent) => {
    event.preventDefault();
    if (creating) return;
    const cleanUsd = parseFlexibleDecimalInput(newAmountUsd, 2);
    if (!newCustomerId || cleanUsd === null || !decIsPositive(cleanUsd, 2)) {
      notify({ variant: 'error', title: 'Selecciona cliente e ingresa monto en USD' });
      return;
    }
    setCreating(true);
    try {
      await receivablesApi.create({
        cliente_id: Number(newCustomerId),
        monto_usd: cleanUsd,
        fecha_vencimiento: newDueDate || undefined,
        concepto: newConcept.trim() || null,
      });
      setCreateOpen(false);
      setNewAmountUsd('');
      setNewConcept('');
      notify({ variant: 'success', title: 'Crédito registrado' });
      void loadData();
    } catch (err) {
      notify({
        variant: 'error',
        title: 'No se pudo registrar el crédito',
        description: err instanceof ApiClientError ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setCreating(false);
    }
  };

  const columns: DataTableColumn<ReceivableItem>[] = [
    {
      key: 'cliente',
      header: 'Cliente / C.I. o RIF',
      render: (row) => (
        <div className="min-w-0">
          <p className="font-semibold text-ink-primary truncate">{row.cliente_nombre}</p>
          <p className="text-[12px] font-mono text-ink-muted">{row.cliente_documento}</p>
        </div>
      ),
    },
    {
      key: 'documento',
      header: 'Documento',
      render: (row) => (
        <div>
          <p className="font-mono text-[13px] text-ink-primary">{row.numero_cuenta}</p>
          <p className="text-[11px] font-mono text-ink-muted tabular-nums">
            Vence: {formatDateVE(row.fecha_vencimiento)}
          </p>
        </div>
      ),
    },
    {
      key: 'monto',
      header: 'Monto venta',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-[13px] text-ink-secondary tabular-nums">
          {formatUSD(row.monto_usd)}
        </span>
      ),
    },
    {
      key: 'abonado',
      header: 'Abonado',
      align: 'right',
      render: (row) => {
        const paid = decSub(row.monto_usd, row.saldo_pendiente_usd, 2);
        return (
          <span className="font-mono text-[13px] font-semibold text-status-success tabular-nums">
            {formatUSD(paid)}
          </span>
        );
      },
    },
    {
      key: 'saldo',
      header: 'Debe ($ / Bs.)',
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums whitespace-nowrap">
          <strong className="text-ink-primary">{formatUSD(row.saldo_pendiente_usd)}</strong>{' '}
          <span className="text-[12px] text-ink-muted">
            ({formatVES(decToVes(row.saldo_pendiente_usd, effectiveRate, 2))})
          </span>
        </span>
      ),
    },
    {
      key: 'estado',
      header: 'Estado',
      align: 'center',
      render: (row) => {
        const badge = getDueStatus(row);
        return <StatusBadge variant={badge.variant}>{badge.label}</StatusBadge>;
      },
    },
    {
      key: 'accion',
      header: 'Acción',
      align: 'right',
      render: (row) =>
        row.estado === 'pendiente' || row.estado === 'parcial' ? (
          <Button variant="secondary" size="sm" onClick={() => openPayModal(row)}>
            Cobrar abono
          </Button>
        ) : (
          <span className="text-[12px] text-ink-muted">Saldada</span>
        ),
    },
  ];

  return (
    <GestionLayout
      title="Créditos y abonos"
      subtitle="Saldos indexados en USD y pagos parciales a tasa BCV del día"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <MetricCard
            title="Total por cobrar"
            value={formatUSD(stats.totalDue)}
            subtitle={formatVES(decToVes(stats.totalDue, effectiveRate, 2))}
          />
          <MetricCard
            title="Clientes con deuda"
            value={String(stats.clientsCount)}
            subtitle={`${stats.dueTodayCount} por vencer hoy`}
            subtitleTone={stats.dueTodayCount > 0 ? 'warning' : 'muted'}
          />
          <MetricCard
            title="Saldo vencido"
            value={formatUSD(stats.overdueDue)}
            subtitle={formatVES(decToVes(stats.overdueDue, effectiveRate, 2))}
            subtitleTone={decIsPositive(stats.overdueDue, 2) ? 'danger' : 'muted'}
            className={decIsPositive(stats.overdueDue, 2) ? 'border-status-danger-border' : ''}
          />
          <MetricCard
            title="Documentos listados"
            value={String(filtered.length)}
            subtitle="Indexados a USD"
          />
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="w-full sm:w-[270px]">
              <InputField
                placeholder="Buscar cliente, C.I. o RIF…"
                leftAdornment={<SearchIcon size={16} />}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="w-[170px]">
              <SelectField
                aria-label="Filtrar por estado"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">Estado: Todos</option>
                <option value="pendiente">Pendiente</option>
                <option value="parcial">Parcial</option>
                <option value="pagada">Pagada</option>
              </SelectField>
            </div>
          </div>

          <Button
            variant="primary"
            size="md"
            leftIcon={<PlusIcon size={16} />}
            onClick={() => setCreateOpen(true)}
          >
            Nuevo crédito
          </Button>
        </div>

        <DataTable
          columns={columns}
          rows={filtered}
          rowKey={(r) => r.id}
          loading={loading}
          error={error}
          onRetry={() => void loadData()}
          emptyTitle="Sin créditos pendientes"
          emptyDescription="Las ventas a crédito o deudas registradas aparecerán aquí."
          renderMobileCard={(row) => {
            const badge = getDueStatus(row);
            return (
              <DataCard
                title={row.cliente_nombre}
                subtitle={`${row.numero_cuenta} · Vence ${formatDateVE(row.fecha_vencimiento)}`}
                badge={{ label: badge.label, variant: badge.variant }}
                facts={[
                  { label: 'Debe USD', value: formatUSD(row.saldo_pendiente_usd), mono: true },
                  {
                    label: 'Debe Bs.',
                    value: formatVES(decToVes(row.saldo_pendiente_usd, effectiveRate, 2)),
                    mono: true,
                  },
                ]}
                actions={
                  row.estado === 'pendiente' || row.estado === 'parcial' ? (
                    <Button variant="secondary" size="sm" onClick={() => openPayModal(row)}>
                      Cobrar abono
                    </Button>
                  ) : null
                }
              />
            );
          }}
        />
      </div>

      {/* Modal cobrar abono */}
      <Modal
        open={Boolean(activeAccount)}
        onClose={() => setActiveAccount(null)}
        title="Cobrar abono"
        description={
          activeAccount
            ? `${activeAccount.cliente_nombre} · Saldo ${formatUSD(activeAccount.saldo_pendiente_usd)}`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setActiveAccount(null)} disabled={paying}>
              Cancelar
            </Button>
            <Button type="submit" form="rec-pay-form" variant="primary" loading={paying}>
              Registrar abono
            </Button>
          </>
        }
      >
        <form id="rec-pay-form" onSubmit={(e) => void handleRegisterPayment(e)} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <SelectField
              label="Método de pago"
              value={payMethod}
              onChange={(e) => {
                const m = e.target.value;
                setPayMethod(m);
                setPayCurrency(m === 'efectivo_usd' || m === 'zelle' ? 'USD' : 'VES');
              }}
            >
              <option value="efectivo_usd">Efectivo $</option>
              <option value="zelle">Zelle ($)</option>
              <option value="efectivo_ves">Efectivo Bs.</option>
              <option value="pago_movil">Pago Móvil (Bs.)</option>
              <option value="debito">Punto Débito (Bs.)</option>
            </SelectField>
            <InputField
              label={`Monto (${payCurrency === 'USD' ? '$' : 'Bs.'})`}
              required
              mono
              inputMode="decimal"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
            />
          </div>
          <InputField
            label="Referencia (opcional)"
            mono
            value={payRef}
            onChange={(e) => setPayRef(e.target.value)}
          />
        </form>
      </Modal>

      {/* Modal nuevo crédito */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Registrar nuevo crédito"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)} disabled={creating}>
              Cancelar
            </Button>
            <Button type="submit" form="rec-create-form" variant="primary" loading={creating}>
              Guardar crédito
            </Button>
          </>
        }
      >
        <form
          id="rec-create-form"
          onSubmit={(e) => void handleCreateReceivable(e)}
          className="space-y-4"
        >
          <SelectField
            label="Cliente"
            required
            value={newCustomerId}
            onChange={(e) => setNewCustomerId(e.target.value)}
          >
            <option value="">Selecciona un cliente…</option>
            {customers.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.nombre} ({c.documento_completo})
              </option>
            ))}
          </SelectField>
          <InputField
            label="Monto USD"
            required
            mono
            inputMode="decimal"
            value={newAmountUsd}
            onChange={(e) => setNewAmountUsd(e.target.value)}
          />
          <InputField
            label="Fecha de vencimiento (opcional)"
            type="date"
            value={newDueDate}
            onChange={(e) => setNewDueDate(e.target.value)}
          />
          <InputField
            label="Concepto (opcional)"
            placeholder="ej. Nota de entrega #45"
            value={newConcept}
            onChange={(e) => setNewConcept(e.target.value)}
          />
        </form>
      </Modal>
    </GestionLayout>
  );
}
