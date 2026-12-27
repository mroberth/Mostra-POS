import { useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../../shared/api/client';
import {
  Button,
  DownloadIcon,
  InputField,
  ShieldCheckIcon,
  StateView,
  StatusBadge,
  useToast,
} from '../../shared/components';
import { formatUSD, formatVES } from '../../shared/utils/money';
import {
  fiscalApi,
  type ArchiveVerificationResult,
  type HistoricalArchiveItem,
  type PurchasesBookResponse,
  type SalesBookResponse,
} from './fiscalApi';

export interface FiscalBooksAndArchivePanelProps {
  mode: 'libros' | 'archivo';
  canConfigure: boolean;
}

export function FiscalBooksAndArchivePanel({ mode, canConfigure }: FiscalBooksAndArchivePanelProps) {
  const { showToast } = useToast();
  const today = new Date().toISOString().slice(0, 10);
  const firstOfMonth = `${today.slice(0, 8)}01`;

  const [from, setFrom] = useState(firstOfMonth);
  const [to, setTo] = useState(today);
  const [bookType, setBookType] = useState<'ventas' | 'compras'>('ventas');
  const [includeUsdRef, setIncludeUsdRef] = useState(true);
  const [loading, setLoading] = useState(true);
  const [salesBook, setSalesBook] = useState<SalesBookResponse | null>(null);
  const [purchasesBook, setPurchasesBook] = useState<PurchasesBookResponse | null>(null);
  const [archives, setArchives] = useState<HistoricalArchiveItem[]>([]);
  const [encryptArchive, setEncryptArchive] = useState(true);
  const [creatingArchive, setCreatingArchive] = useState(false);
  const [verifyingId, setVerifyingId] = useState<number | null>(null);
  const [lastVerification, setLastVerification] = useState<ArchiveVerificationResult | null>(null);

  const loadBooks = useCallback(async () => {
    setLoading(true);
    try {
      if (bookType === 'ventas') {
        const res = await fiscalApi.getSalesBook(from, to, includeUsdRef);
        setSalesBook(res.data);
      } else {
        const res = await fiscalApi.getPurchasesBook(from, to, includeUsdRef);
        setPurchasesBook(res.data);
      }
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : 'Error consultando libro fiscal.', 'error');
    } finally {
      setLoading(false);
    }
  }, [bookType, from, to, includeUsdRef, showToast]);

  const loadArchives = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fiscalApi.listArchives();
      setArchives(res.data);
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : 'Error cargando archivos fiscales.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (mode === 'libros') void loadBooks();
    else void loadArchives();
  }, [mode, loadBooks, loadArchives]);

  const handleExport = async (formato: 'csv' | 'txt') => {
    try {
      await fiscalApi.downloadBookExport(bookType, formato, from, to, includeUsdRef);
      showToast(`Libro de ${bookType} exportado (${formato.toUpperCase()})`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al exportar.', 'error');
    }
  };

  const handleCreateArchive = async () => {
    setCreatingArchive(true);
    try {
      const res = await fiscalApi.createArchive({ desde: from, hasta: to, cifrar: encryptArchive });
      showToast(`Archivo histórico ${res.data.codigo_archivo} generado`, 'success');
      await loadArchives();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : 'No se pudo generar el archivo histórico.', 'error');
    } finally {
      setCreatingArchive(false);
    }
  };

  const handleVerifyArchive = async (id: number) => {
    setVerifyingId(id);
    try {
      const res = await fiscalApi.verifyArchive(id);
      setLastVerification(res.data);
      showToast(res.data.detalle, res.data.integro ? 'success' : 'error');
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : 'Error verificando archivo.', 'error');
    } finally {
      setVerifyingId(null);
    }
  };

  if (mode === 'libros') {
    return (
      <section className="space-y-4 rounded-lg border border-line-subtle bg-surface p-5">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line-subtle pb-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setBookType('ventas')}
                className={`min-h-[44px] cursor-pointer rounded-md border px-3 text-[13px] font-semibold ${
                  bookType === 'ventas'
                    ? 'border-line-focus bg-brand-primary text-brand-primary-fg'
                    : 'border-line-subtle bg-canvas text-ink-primary'
                }`}
              >
                Libro de Ventas
              </button>
              <button
                type="button"
                onClick={() => setBookType('compras')}
                className={`min-h-[44px] cursor-pointer rounded-md border px-3 text-[13px] font-semibold ${
                  bookType === 'compras'
                    ? 'border-line-focus bg-brand-primary text-brand-primary-fg'
                    : 'border-line-subtle bg-canvas text-ink-primary'
                }`}
              >
                Libro de Compras
              </button>
            </div>
            <InputField label="Desde" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            <InputField label="Hasta" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-[13px] text-ink-secondary">
              <input type="checkbox" checked={includeUsdRef} onChange={(e) => setIncludeUsdRef(e.target.checked)} className="h-4 w-4" />
              <span>Incluir Ref. USD</span>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="md" className="min-h-[44px]" leftIcon={<DownloadIcon size={16} />} onClick={() => void handleExport('csv')}>
              Exportar CSV
            </Button>
            <Button variant="secondary" size="md" className="min-h-[44px]" leftIcon={<DownloadIcon size={16} />} onClick={() => void handleExport('txt')}>
              Exportar TXT
            </Button>
          </div>
        </div>

        {loading ? (
          <StateView kind="loading" title="Generando libro fiscal en Bs" skeletonLines={3} />
        ) : bookType === 'ventas' ? (
          !salesBook || salesBook.filas.length === 0 ? (
            <StateView kind="empty" title="Sin registros en el período" description="Emite documentos fiscales en el rango seleccionado para poblar el Libro de Ventas." />
          ) : (
            <div className="space-y-4">
              <div className="overflow-x-auto rounded-md border border-line-subtle">
                <table className="w-full border-collapse text-left text-[12px] tabular-nums">
                  <thead>
                    <tr className="border-b border-line-subtle bg-subtle font-semibold text-ink-secondary">
                      <th className="px-3 py-2.5">Fecha</th>
                      <th className="px-3 py-2.5">Documento</th>
                      <th className="px-3 py-2.5">Control</th>
                      <th className="px-3 py-2.5">Cliente</th>
                      <th className="px-3 py-2.5 text-right">Exento Bs</th>
                      <th className="px-3 py-2.5 text-right">BI 16% Bs</th>
                      <th className="px-3 py-2.5 text-right">IVA 16% Bs</th>
                      <th className="px-3 py-2.5 text-right">IGTF Bs</th>
                      <th className="px-3 py-2.5 text-right">Total Bs</th>
                      {includeUsdRef && <th className="px-3 py-2.5 text-right">Ref. USD</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-subtle">
                    {salesBook.filas.map((r, i) => (
                      <tr key={i} className="h-10 hover:bg-canvas">
                        <td className="px-3 py-1.5">{r.fecha}</td>
                        <td className="px-3 py-1.5 font-mono font-semibold">{r.numero_documento}</td>
                        <td className="px-3 py-1.5 font-mono text-ink-secondary">{r.numero_control || '—'}</td>
                        <td className="px-3 py-1.5">{r.cliente_nombre}</td>
                        <td className="px-3 py-1.5 text-right">{formatVES(r.exento_ves)}</td>
                        <td className="px-3 py-1.5 text-right">{formatVES(r.base_general_ves)}</td>
                        <td className="px-3 py-1.5 text-right">{formatVES(r.iva_general_ves)}</td>
                        <td className="px-3 py-1.5 text-right">{formatVES(r.igtf_ves)}</td>
                        <td className="px-3 py-1.5 text-right font-bold">{formatVES(r.total_ves)}</td>
                        {includeUsdRef && <td className="px-3 py-1.5 text-right text-ink-secondary">{r.total_usd_ref ? formatUSD(r.total_usd_ref) : '—'}</td>}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-line-strong bg-subtle font-bold">
                      <td colSpan={4} className="px-3 py-2">TOTALES DEL PERÍODO</td>
                      <td className="px-3 py-2 text-right">{formatVES(salesBook.totales.exento_ves || '0')}</td>
                      <td className="px-3 py-2 text-right">{formatVES(salesBook.totales.base_general_ves || '0')}</td>
                      <td className="px-3 py-2 text-right">{formatVES(salesBook.totales.iva_general_ves || '0')}</td>
                      <td className="px-3 py-2 text-right">{formatVES(salesBook.totales.igtf_ves || '0')}</td>
                      <td className="px-3 py-2 text-right">{formatVES(salesBook.totales.total_ves || '0')}</td>
                      {includeUsdRef && <td className="px-3 py-2 text-right">{formatUSD(salesBook.totales.total_usd_ref || '0')}</td>}
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p className="text-[12px] text-ink-secondary tabular-nums">
                Retenciones en el período — IVA: <strong>{formatVES(salesBook.totales.retenciones_iva_ves || '0')}</strong> · ISLR: <strong>{formatVES(salesBook.totales.retenciones_islr_ves || '0')}</strong>
              </p>
            </div>
          )
        ) : !purchasesBook || purchasesBook.filas.length === 0 ? (
          <StateView kind="empty" title="Sin compras en el período" description="Registra facturas de proveedores para generar el Libro de Compras SENIAT." />
        ) : (
          <div className="overflow-x-auto rounded-md border border-line-subtle">
            <table className="w-full border-collapse text-left text-[12px] tabular-nums">
              <thead>
                <tr className="border-b border-line-subtle bg-subtle font-semibold text-ink-secondary">
                  <th className="px-3 py-2.5">Fecha</th>
                  <th className="px-3 py-2.5">Factura Prov.</th>
                  <th className="px-3 py-2.5">Control</th>
                  <th className="px-3 py-2.5">Proveedor</th>
                  <th className="px-3 py-2.5 text-right">Base Bs</th>
                  <th className="px-3 py-2.5 text-right">IVA Bs</th>
                  <th className="px-3 py-2.5 text-right">Total Bs</th>
                  {includeUsdRef && <th className="px-3 py-2.5 text-right">Ref. USD</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {purchasesBook.filas.map((r, i) => (
                  <tr key={i} className="h-10 hover:bg-canvas">
                    <td className="px-3 py-1.5">{r.fecha_factura}</td>
                    <td className="px-3 py-1.5 font-mono font-semibold">{r.numero_factura_proveedor}</td>
                    <td className="px-3 py-1.5 font-mono text-ink-secondary">{r.numero_control_proveedor || '—'}</td>
                    <td className="px-3 py-1.5">{r.proveedor_nombre} ({r.proveedor_documento})</td>
                    <td className="px-3 py-1.5 text-right">{formatVES(r.subtotal_ves)}</td>
                    <td className="px-3 py-1.5 text-right">{formatVES(r.impuesto_iva_ves)}</td>
                    <td className="px-3 py-1.5 text-right font-bold">{formatVES(r.total_ves)}</td>
                    {includeUsdRef && <td className="px-3 py-1.5 text-right text-ink-secondary">{r.total_usd_ref ? formatUSD(r.total_usd_ref) : '—'}</td>}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-line-strong bg-subtle font-bold">
                  <td colSpan={4} className="px-3 py-2">TOTALES DEL PERÍODO</td>
                  <td className="px-3 py-2 text-right">{formatVES(purchasesBook.totales.subtotal_ves || '0')}</td>
                  <td className="px-3 py-2 text-right">{formatVES(purchasesBook.totales.impuesto_iva_ves || '0')}</td>
                  <td className="px-3 py-2 text-right">{formatVES(purchasesBook.totales.total_ves || '0')}</td>
                  {includeUsdRef && <td className="px-3 py-2 text-right">{formatUSD(purchasesBook.totales.total_usd_ref || '0')}</td>}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
    );
  }

  // Modo archivo histórico 10 años (FIS-07)
  return (
    <section className="space-y-4 rounded-lg border border-line-subtle bg-surface p-5">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line-subtle pb-4">
        <div>
          <h2 className="text-[16px] font-bold text-ink-primary">Archivo histórico fiscal (10 años)</h2>
          <p className="text-[13px] text-ink-secondary">
            Empaqueta libros fiscales, JSON de conservación y manifiesto SHA-256 en ZIP cifrado con AES-256-GCM listo para inspección SENIAT.
          </p>
        </div>
        {canConfigure && (
          <div className="flex flex-wrap items-end gap-2">
            <InputField label="Desde" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            <InputField label="Hasta" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-[13px]">
              <input type="checkbox" checked={encryptArchive} onChange={(e) => setEncryptArchive(e.target.checked)} className="h-4 w-4" />
              <span>Cifrar AES-256-GCM</span>
            </label>
            <Button variant="primary" size="md" className="min-h-[44px]" isLoading={creatingArchive} onClick={() => void handleCreateArchive()}>
              Generar paquete
            </Button>
          </div>
        )}
      </div>

      {lastVerification && (
        <div
          role="status"
          className={`rounded-md border px-4 py-2.5 text-[13px] font-medium ${
            lastVerification.integro
              ? 'border-status-success-border bg-status-success-bg text-status-success'
              : 'border-status-danger-border bg-status-danger-bg text-status-danger'
          }`}
        >
          <strong>{lastVerification.codigo_archivo}:</strong> {lastVerification.detalle}
        </div>
      )}

      {loading ? (
        <StateView kind="loading" title="Cargando archivos históricos" skeletonLines={2} />
      ) : archives.length === 0 ? (
        <StateView kind="empty" title="Sin paquetes generados" description="Genera tu primer paquete histórico mensual para cumplir la conservación legal de 10 años." />
      ) : (
        <div className="overflow-x-auto rounded-md border border-line-subtle">
          <table className="w-full border-collapse text-left text-[13px] tabular-nums">
            <thead>
              <tr className="border-b border-line-subtle bg-subtle font-semibold text-ink-secondary">
                <th className="px-4 py-3">Código</th>
                <th className="px-4 py-3">Período</th>
                <th className="px-4 py-3">Retener hasta</th>
                <th className="px-4 py-3 text-right">Docs</th>
                <th className="px-4 py-3">Protección</th>
                <th className="px-4 py-3 text-right">Auditoría</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-subtle">
              {archives.map((arc) => (
                <tr key={arc.id} className="h-12 hover:bg-canvas">
                  <td className="px-4 py-2 font-mono font-semibold text-ink-primary">{arc.codigo_archivo}</td>
                  <td className="px-4 py-2">{arc.periodo_desde} → {arc.periodo_hasta}</td>
                  <td className="px-4 py-2 font-semibold">{arc.retener_hasta}</td>
                  <td className="px-4 py-2 text-right">{arc.total_documentos}</td>
                  <td className="px-4 py-2">
                    <StatusBadge variant={arc.cifrado_aes_gcm ? 'success' : 'neutral'}>
                      {arc.cifrado_aes_gcm ? 'AES-256-GCM + SHA-256' : 'ZIP + SHA-256'}
                    </StatusBadge>
                  </td>
                  <td className="px-4 py-2 text-right">
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<ShieldCheckIcon size={16} />}
                      isLoading={verifyingId === arc.id}
                      onClick={() => void handleVerifyArchive(arc.id)}
                    >
                      Verificar integridad
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
