import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  ConfirmDialog,
  DataCard,
  DataTable,
  InputField,
  SelectField,
  StatusBadge,
  useToast,
  type DataTableColumn,
} from '../../design-system';
import { ApiClientError } from '../../shared/api/client';
import {
  salesApi,
  type SaleDetail,
  type SaleSummaryItem,
} from '../../shared/api/salesApi';
import { formatDateTimeVE } from '../../shared/utils/localeVe';
import { formatUSD, formatVES } from '../../shared/utils/money';
import { SaleSuccessModal } from '../pos/SaleSuccessModal';
import { GestionLayout } from './GestionLayout';
import { SaleReturnModal } from './SaleReturnModal';

export function VentasPage() {
  const { notify } = useToast();
  const [sales, setSales] = useState<SaleSummaryItem[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [previewSale, setPreviewSale] = useState<SaleDetail | null>(null);
  const [returnTarget, setReturnTarget] = useState<SaleSummaryItem | null>(null);
  const [voidTarget, setVoidTarget] = useState<SaleSummaryItem | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voiding, setVoiding] = useState(false);

  const loadSales = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await salesApi.listSales({
        estado: statusFilter || undefined,
        limite: 60,
      });
      setSales(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar las ventas.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadSales();
  }, [loadSales]);

  const handleOpenPreview = async (saleId: number) => {
    try {
      const res = await salesApi.getSale(saleId);
      setPreviewSale(res.data);
    } catch (err) {
      notify({
        variant: 'error',
        title: 'No se pudo cargar el ticket',
        description: err instanceof ApiClientError ? err.message : 'Intenta nuevamente.',
      });
    }
  };

  const handleVoid = async () => {
    if (!voidTarget || voiding) return;
    if (!voidReason.trim()) {
      notify({ variant: 'error', title: 'Indica el motivo de anulación' });
      return;
    }
    setVoiding(true);
    try {
      await salesApi.voidSale(voidTarget.id, voidReason.trim());
      setVoidTarget(null);
      setVoidReason('');
      notify({
        variant: 'success',
        title: 'Venta anulada',
        description: 'Las existencias se revirtieron automáticamente.',
      });
      void loadSales();
    } catch (err) {
      notify({
        variant: 'error',
        title: 'No se pudo anular la venta',
        description: err instanceof ApiClientError ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setVoiding(false);
    }
  };

  const columns: DataTableColumn<SaleSummaryItem>[] = [
    {
      key: 'ticket',
      header: 'Ticket',
      render: (row) => (
        <span className="font-mono font-bold text-ink-primary">#{row.numero_venta}</span>
      ),
    },
    {
      key: 'fecha',
      header: 'Fecha / hora',
      render: (row) => (
        <span className="font-mono text-[12px] text-ink-secondary tabular-nums">
          {formatDateTimeVE(row.creado_en)}
        </span>
      ),
    },
    {
      key: 'cliente',
      header: 'Cliente',
      render: (row) => (
        <span className="text-[13px] text-ink-primary font-medium">
          {row.cliente_nombre || 'Consumidor final'}
        </span>
      ),
    },
    {
      key: 'cajero',
      header: 'Cajero',
      render: (row) => <span className="text-[13px] text-ink-secondary">{row.cajero_nombre}</span>,
    },
    {
      key: 'total',
      header: 'Total USD / Bs.',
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
      align: 'center',
      render: (row) => (
        <StatusBadge
          variant={
            row.estado === 'completada'
              ? 'success'
              : row.estado === 'anulada'
                ? 'danger'
                : 'warning'
          }
        >
          {row.estado === 'completada'
            ? 'Emitida'
            : row.estado === 'anulada'
              ? 'Anulada'
              : 'Reembolsada'}
        </StatusBadge>
      ),
    },
    {
      key: 'acciones',
      header: 'Acciones',
      align: 'right',
      render: (row) => (
        <div className="inline-flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => void handleOpenPreview(row.id)}>
            Ver ticket
          </Button>
          {row.estado === 'completada' && (
            <>
              <Button variant="ghost" size="sm" onClick={() => setReturnTarget(row)}>
                Devolver
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="!text-status-danger"
                onClick={() => {
                  setVoidTarget(row);
                  setVoidReason('');
                }}
              >
                Anular
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <GestionLayout title="Ventas" subtitle="Historial de tickets emitidos y anulaciones">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="w-[190px]">
            <SelectField
              aria-label="Filtrar por estado de venta"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">Estado: Todas</option>
              <option value="completada">Emitidas</option>
              <option value="anulada">Anuladas</option>
              <option value="reembolsada">Reembolsadas</option>
            </SelectField>
          </div>
          <span className="text-[12px] text-ink-muted tabular-nums">
            {sales.length} tickets recientes
          </span>
        </div>

        <DataTable
          columns={columns}
          rows={sales}
          rowKey={(r) => r.id}
          loading={loading}
          error={error}
          onRetry={() => void loadSales()}
          emptyTitle="Sin ventas registradas"
          renderMobileCard={(row) => (
            <DataCard
              title={`#${row.numero_venta} · ${row.cliente_nombre || 'Consumidor final'}`}
              subtitle={formatDateTimeVE(row.creado_en)}
              badge={{
                label: row.estado === 'completada' ? 'Emitida' : 'Anulada',
                variant: row.estado === 'completada' ? 'success' : 'danger',
              }}
              facts={[
                { label: 'USD', value: formatUSD(row.total_usd), mono: true },
                { label: 'Bs.', value: formatVES(row.total_ves), mono: true },
              ]}
              actions={
                <Button variant="secondary" size="sm" onClick={() => void handleOpenPreview(row.id)}>
                  Ver ticket
                </Button>
              }
            />
          )}
        />
      </div>

      <SaleSuccessModal
        sale={previewSale}
        mode="preview"
        onNewSale={() => setPreviewSale(null)}
      />

      <SaleReturnModal
        sale={returnTarget}
        onClose={() => setReturnTarget(null)}
        onChanged={() => void loadSales()}
      />

      <ConfirmDialog
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        onConfirm={handleVoid}
        title={voidTarget ? `Anular venta #${voidTarget.numero_venta}` : 'Anular venta'}
        description="Esta acción revierte las existencias en el turno abierto actual y deja registro de auditoría."
        confirmLabel="Confirmar anulación"
        destructive
        loading={voiding}
      >
        <InputField
          label="Motivo de anulación"
          required
          placeholder="ej. Error de cobro o devolución inmediata"
          value={voidReason}
          onChange={(e) => setVoidReason(e.target.value)}
        />
      </ConfirmDialog>
    </GestionLayout>
  );
}
