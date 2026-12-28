import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ApiClientError } from '../../shared/api/client';
import {
  Button,
  DataCard,
  DialogShell,
  FormModal,
  InputField,
  MetricCard,
  PlusIcon,
  RefreshIcon,
  ScreenHeader,
  SelectField,
  StateView,
  StatusBadge,
  useToast,
} from '../../shared/components';
import { formatUSD, formatVES } from '../../shared/utils/money';
import { generateQrMatrix } from '../../shared/utils/qrSvg';
import { salesApi } from '../pos/salesApi';
import type { SaleSummaryItem } from '../pos/types';
import { settingsApi } from '../settings/settingsApi';
import { FiscalBooksAndArchivePanel } from './FiscalBooksAndArchivePanel';
import {
  fiscalApi,
  type FiscalDocType,
  type FiscalDocumentItem,
  type FiscalSeriesItem,
  type FiscalTransmissionStatus,
} from './fiscalApi';

export interface FiscalViewProps {
  canEmit: boolean;
  canConfigure: boolean;
}

type FiscalTab = 'documentos' | 'libros' | 'contingencia' | 'series' | 'archivo' | 'imprenta';

const DOC_TYPE_LABELS: Record<FiscalDocType, string> = {
  factura: 'Factura fiscal',
  nota_credito: 'Nota de crédito',
  nota_debito: 'Nota de débito',
  guia_despacho: 'Guía de despacho',
};

const STATUS_BADGE: Record<
  FiscalTransmissionStatus,
  { label: string; variant: 'success' | 'warning' | 'danger' | 'info' | 'neutral' }
> = {
  emitido: { label: 'Emitido', variant: 'success' },
  contingencia_transmitida: { label: 'Contingencia enviada', variant: 'info' },
  contingencia_pendiente: { label: 'Contingencia pendiente', variant: 'warning' },
  pendiente: { label: 'Pendiente', variant: 'neutral' },
  error: { label: 'Error transmisión', variant: 'danger' },
};

export function FiscalView({ canEmit, canConfigure }: FiscalViewProps) {
  const { showToast } = useToast();
  const [tab, setTab] = useState<FiscalTab>('documentos');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [series, setSeries] = useState<FiscalSeriesItem[]>([]);
  const [documents, setDocuments] = useState<FiscalDocumentItem[]>([]);
  const [recentSales, setRecentSales] = useState<SaleSummaryItem[]>([]);
  const [filterType, setFilterType] = useState('');
  const [detailDoc, setDetailDoc] = useState<FiscalDocumentItem | null>(null);
  const [retryingId, setRetryingId] = useState<number | null>(null);
  const [flushingQueue, setFlushingQueue] = useState(false);

  // Config Imprenta Digital
  const [modalidad, setModalidad] = useState('no_fiscal');
  const [provider, setProvider] = useState('sandbox_local');
  const [imprentaUrl, setImprentaUrl] = useState('');
  const [imprentaRif, setImprentaRif] = useState('J-00000000-0');
  const [imprentaProv, setImprentaProv] = useState('SNAT/2024/000102');
  const [controlPrefix, setControlPrefix] = useState('00');
  const [contingencyActive, setContingencyActive] = useState(false);
  const [contingencyReason, setContingencyReason] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);

  // Modal Emitir Factura desde Venta
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [selectedSaleId, setSelectedSaleId] = useState('');
  const [emittingInvoice, setEmittingInvoice] = useState(false);

  // Modal NC / ND fiscal (FIS-06)
  const [noteMode, setNoteMode] = useState<'nota_credito' | 'nota_debito' | null>(null);
  const [noteOriginId, setNoteOriginId] = useState('');
  const [noteBaseUsd, setNoteBaseUsd] = useState('');
  const [noteIvaRate, setNoteIvaRate] = useState('16.0000');
  const [noteReason, setNoteReason] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  // Modal Guía de Despacho (FIS-06)
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideOriginId, setGuideOriginId] = useState('');
  const [guideClientDoc, setGuideClientDoc] = useState('J-00000000-0');
  const [guideClientName, setGuideClientName] = useState('');
  const [guideOriginAddr, setGuideOriginAddr] = useState('');
  const [guideDestAddr, setGuideDestAddr] = useState('');
  const [guideCarrier, setGuideCarrier] = useState('');
  const [guidePlate, setGuidePlate] = useState('');
  const [guideDriver, setGuideDriver] = useState('');
  const [guideCargo, setGuideCargo] = useState('');
  const [savingGuide, setSavingGuide] = useState(false);

  // Modal Contingencia manual (FIS-03)
  const [contOpen, setContOpen] = useState(false);
  const [contType, setContType] = useState<FiscalDocType>('factura');
  const [contControl, setContControl] = useState('');
  const [contClientDoc, setContClientDoc] = useState('V-00000000');
  const [contClientName, setContClientName] = useState('Consumidor final');
  const [contTotalUsd, setContTotalUsd] = useState('');
  const [contIvaRate, setContIvaRate] = useState('16.0000');
  const [contReason, setContReason] = useState('Corte eléctrico / falla de red');
  const [savingCont, setSavingCont] = useState(false);

  // Modal Nueva Serie (FIS-01)
  const [seriesOpen, setSeriesOpen] = useState(false);
  const [sType, setSType] = useState<FiscalDocType>('factura');
  const [sCode, setSCode] = useState('');
  const [sPrefix, setSPrefix] = useState('');
  const [sIsCont, setSIsCont] = useState(false);
  const [sFrom, setSFrom] = useState('');
  const [sTo, setSTo] = useState('');
  const [savingSeries, setSavingSeries] = useState(false);

  const noteBaseError = (() => {
    const raw = noteBaseUsd.trim().replace(',', '.');
    if (raw === '') return null;
    if (!/^\d+(\.\d{1,2})?$/.test(raw) || Number(raw) <= 0) {
      return 'Ingresa una base mayor a 0 (máx. 2 decimales).';
    }
    return null;
  })();

  const contTotalError = (() => {
    const raw = contTotalUsd.trim().replace(',', '.');
    if (raw === '') return null;
    if (!/^\d+(\.\d{1,2})?$/.test(raw) || Number(raw) <= 0) {
      return 'Ingresa un monto mayor a 0 (máx. 2 decimales).';
    }
    return null;
  })();

  const seriesCodeError = (() => {
    const clean = sCode.trim().toUpperCase();
    if (clean === '') return null;
    if (!/^[A-Z0-9-]{1,20}$/.test(clean)) {
      return 'Usa solo letras mayúsculas, números o guion.';
    }
    return null;
  })();

  const seriesRangeError = (() => {
    if (!sIsCont || sFrom.trim() === '' || sTo.trim() === '') return null;
    const fromDigits = sFrom.replace(/\D/g, '');
    const toDigits = sTo.replace(/\D/g, '');
    if (fromDigits === '' || toDigits === '') {
      return 'Los rangos de control deben incluir dígitos.';
    }
    if (BigInt(fromDigits) > BigInt(toDigits)) {
      return 'El control inicial no puede ser mayor al final.';
    }
    return null;
  })();

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [seriesRes, docsRes, salesRes, cfgRes] = await Promise.all([
        fiscalApi.listSeries(),
        fiscalApi.listDocuments(filterType ? { tipo_documento: filterType } : {}),
        salesApi.listSales({ estado: 'completada', limite: 30 }).catch(() => ({ data: [] as SaleSummaryItem[] })),
        settingsApi.getAll().catch(() => null),
      ]);
      setSeries(seriesRes.data);
      setDocuments(docsRes.data);
      setRecentSales(salesRes.data);
      if (cfgRes?.data?.valores) {
        const v = cfgRes.data.valores;
        setModalidad(String(v['fiscal.modalidad_emision'] ?? 'no_fiscal'));
        setProvider(String(v['fiscal.imprenta_proveedor'] ?? 'sandbox_local'));
        setImprentaUrl(String(v['fiscal.imprenta_url'] ?? ''));
        setImprentaRif(String(v['fiscal.imprenta_rif'] ?? 'J-00000000-0'));
        setImprentaProv(String(v['fiscal.imprenta_providencia'] ?? 'SNAT/2024/000102'));
        setControlPrefix(String(v['fiscal.imprenta_prefijo_control'] ?? '00'));
        setContingencyActive(Boolean(v['fiscal.contingencia_activa']));
        setContingencyReason(String(v['fiscal.contingencia_motivo'] ?? ''));
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'No fue posible cargar el módulo fiscal.');
    } finally {
      setLoading(false);
    }
  }, [filterType]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const emittedInvoices = useMemo(
    () => documents.filter((d) => d.tipo_documento === 'factura' && Boolean(d.numero_control)),
    [documents],
  );

  const pendingQueueCount = useMemo(
    () =>
      documents.filter((d) =>
        ['error', 'contingencia_pendiente', 'pendiente'].includes(d.estado_transmision),
      ).length,
    [documents],
  );

  const handleEmitInvoice = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setEmittingInvoice(true);
    try {
      const res = await fiscalApi.emitInvoiceFromSale({ venta_id: Number(selectedSaleId) });
      showToast(
        `Factura ${res.data.numero_documento} emitida (Control ${res.data.numero_control ?? 'pendiente'})`,
        'success',
      );
      setInvoiceOpen(false);
      await loadData();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : 'Error emitiendo factura fiscal.', 'error');
    } finally {
      setEmittingInvoice(false);
    }
  };

  const handleEmitNote = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!noteMode) return;
    setSavingNote(true);
    try {
      const payload = {
        documento_origen_id: Number(noteOriginId),
        base_imponible_usd: noteBaseUsd,
        tasa_iva: noteIvaRate,
        motivo_emision: noteReason.trim(),
      };
      const res =
        noteMode === 'nota_credito'
          ? await fiscalApi.emitCreditNote(payload)
          : await fiscalApi.emitDebitNote(payload);
      showToast(`${DOC_TYPE_LABELS[noteMode]} ${res.data.numero_documento} emitida`, 'success');
      setNoteMode(null);
      setNoteBaseUsd('');
      setNoteReason('');
      await loadData();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : 'Error emitiendo nota fiscal.', 'error');
    } finally {
      setSavingNote(false);
    }
  };

  const handleEmitGuide = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSavingGuide(true);
    try {
      const res = await fiscalApi.emitDispatchGuide({
        documento_origen_id: guideOriginId ? Number(guideOriginId) : null,
        cliente_documento: guideClientDoc.trim(),
        cliente_nombre: guideClientName.trim(),
        direccion_origen: guideOriginAddr.trim(),
        direccion_destino: guideDestAddr.trim(),
        transportista: guideCarrier.trim(),
        placa_vehiculo: guidePlate.trim(),
        conductor: guideDriver.trim(),
        descripcion_carga: guideCargo.trim(),
      });
      showToast(`Guía de despacho ${res.data.numero_documento} emitida`, 'success');
      setGuideOpen(false);
      await loadData();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : 'Error emitiendo guía de despacho.', 'error');
    } finally {
      setSavingGuide(false);
    }
  };

  const handleRegisterContingency = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSavingCont(true);
    try {
      const res = await fiscalApi.registerContingency({
        tipo_documento: contType,
        numero_control: contControl.trim(),
        cliente_documento: contClientDoc.trim(),
        cliente_nombre: contClientName.trim(),
        total_usd: contTotalUsd,
        tasa_iva: contIvaRate,
        motivo_contingencia: contReason.trim(),
      });
      showToast(`Contingencia ${res.data.numero_documento} encolada`, 'success');
      setContOpen(false);
      setContControl('');
      setContTotalUsd('');
      await loadData();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : 'Error registrando contingencia.', 'error');
    } finally {
      setSavingCont(false);
    }
  };

  const handleRetryDoc = async (id: number) => {
    setRetryingId(id);
    try {
      const res = await fiscalApi.retryTransmission(id);
      showToast(`Transmisión actualizada: ${STATUS_BADGE[res.data.estado_transmision].label}`, 'success');
      await loadData();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : 'Falló el reintento de transmisión.', 'error');
    } finally {
      setRetryingId(null);
    }
  };

  const handleFlushQueue = async () => {
    setFlushingQueue(true);
    try {
      const res = await fiscalApi.flushContingencyQueue();
      showToast(
        `Cola procesada: ${res.data.exitosos} exitosos, ${res.data.fallidos} fallidos`,
        res.data.fallidos > 0 ? 'warning' : 'success',
      );
      await loadData();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : 'No se pudo procesar la cola.', 'error');
    } finally {
      setFlushingQueue(false);
    }
  };

  const handleCreateSeries = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSavingSeries(true);
    try {
      await fiscalApi.createSeries({
        tipo_documento: sType,
        codigo_serie: sCode.trim().toUpperCase(),
        prefijo: sPrefix.trim().toUpperCase(),
        longitud_relleno: 8,
        es_contingencia: sIsCont,
        rango_control_desde: sFrom.trim() || null,
        rango_control_hasta: sTo.trim() || null,
      });
      showToast('Serie fiscal creada', 'success');
      setSeriesOpen(false);
      setSCode('');
      setSPrefix('');
      setSFrom('');
      setSTo('');
      await loadData();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : 'Error creando serie fiscal.', 'error');
    } finally {
      setSavingSeries(false);
    }
  };

  const handleSaveFiscalConfig = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await settingsApi.updateValues({
        'fiscal.modalidad_emision': modalidad,
        'fiscal.imprenta_proveedor': provider,
        'fiscal.imprenta_url': imprentaUrl.trim(),
        'fiscal.imprenta_rif': imprentaRif.trim(),
        'fiscal.imprenta_providencia': imprentaProv.trim(),
        'fiscal.imprenta_prefijo_control': controlPrefix.trim().toUpperCase(),
        'fiscal.contingencia_activa': contingencyActive,
        'fiscal.contingencia_motivo': contingencyReason.trim(),
      });
      showToast('Configuración fiscal guardada', 'success');
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : 'Error guardando configuración fiscal.', 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const detailQrMatrix = useMemo(
    () => (detailDoc?.url_qr_validacion ? generateQrMatrix(detailDoc.url_qr_validacion) : null),
    [detailDoc?.url_qr_validacion],
  );

  return (
    <div className="flex flex-col gap-5">
      <ScreenHeader
        title="Cumplimiento fiscal SENIAT"
        subtitle="Correlativos sin saltos, Imprenta Digital (SNAT/2024/000102 · SNAT/2026/00093), contingencia y documentos fiscales."
        subTabs={[
          { id: 'documentos', label: 'Documentos emitidos' },
          { id: 'libros', label: 'Libros fiscales' },
          { id: 'contingencia', label: `Contingencia (${pendingQueueCount})` },
          { id: 'series', label: 'Series y correlativos' },
          { id: 'archivo', label: 'Archivo 10 años' },
          ...(canConfigure ? [{ id: 'imprenta', label: 'Imprenta Digital' }] : []),
        ]}
        activeSubTab={tab}
        onSelectSubTab={(id) => setTab(id as FiscalTab)}
        action={
          tab === 'documentos' && canEmit ? (
            <Button
              variant="primary"
              size="md"
              className="min-h-[44px]"
              leftIcon={<PlusIcon size={16} />}
              onClick={() => {
                setSelectedSaleId(recentSales[0] ? String(recentSales[0].id) : '');
                setInvoiceOpen(true);
              }}
            >
              Emitir factura fiscal
            </Button>
          ) : tab === 'contingencia' && canEmit ? (
            <Button
              variant="primary"
              size="md"
              className="min-h-[44px]"
              leftIcon={<PlusIcon size={16} />}
              onClick={() => setContOpen(true)}
            >
              Registrar contingencia
            </Button>
          ) : tab === 'series' && canConfigure ? (
            <Button
              variant="primary"
              size="md"
              className="min-h-[44px]"
              leftIcon={<PlusIcon size={16} />}
              onClick={() => setSeriesOpen(true)}
            >
              Nueva serie
            </Button>
          ) : undefined
        }
      />

      {/* Aviso normativo discreto */}
      <div className="rounded-md border border-status-info-border bg-status-info-bg px-4 py-2.5 text-[12px] text-status-info">
        <strong>Marco legal vigente:</strong> SNAT/2026/00084 derogó la homologación previa de software; SNAT/2026/00093 (vigente desde el 19/04/2027) habilita Imprenta Digital o máquina fiscal y limita talonarios físicos a contingencia. Valida los formatos definitivos con tu contador o imprenta autorizada antes de pasar a producción.
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label="Modalidad activa" value={modalidad === 'imprenta_digital' ? 'Imprenta Digital' : modalidad === 'maquina_fiscal' ? 'Máquina Fiscal' : 'No fiscal'} />
        <MetricCard label="Documentos fiscales" value={String(documents.length)} />
        <MetricCard label="Cola pendiente / error" value={String(pendingQueueCount)} />
        <MetricCard label="Series activas" value={String(series.filter((s) => s.activo).length)} />
      </div>

      {loading ? (
        <StateView kind="loading" title="Cargando documentos fiscales" skeletonLines={3} />
      ) : error ? (
        <StateView kind="error" title="Error" description={error} actionLabel="Reintentar" onAction={() => void loadData()} />
      ) : tab === 'documentos' ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line-subtle bg-surface p-3">
            <div className="flex flex-wrap items-center gap-2">
              {(['', 'factura', 'nota_credito', 'nota_debito', 'guia_despacho'] as const).map((t) => (
                <button
                  key={t || 'all'}
                  type="button"
                  onClick={() => setFilterType(t)}
                  className={`min-h-[38px] cursor-pointer rounded-md border px-3 text-[12px] font-semibold ${
                    filterType === t
                      ? 'border-line-focus bg-brand-primary text-brand-primary-fg'
                      : 'border-line-subtle bg-canvas text-ink-primary hover:bg-subtle'
                  }`}
                >
                  {t ? DOC_TYPE_LABELS[t] : 'Todos'}
                </button>
              ))}
            </div>
            {canEmit && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  className="min-h-[40px]"
                  disabled={emittedInvoices.length === 0}
                  onClick={() => {
                    setNoteOriginId(emittedInvoices[0] ? String(emittedInvoices[0].id) : '');
                    setNoteMode('nota_credito');
                  }}
                >
                  + Nota Crédito fiscal
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="min-h-[40px]"
                  disabled={emittedInvoices.length === 0}
                  onClick={() => {
                    setNoteOriginId(emittedInvoices[0] ? String(emittedInvoices[0].id) : '');
                    setNoteMode('nota_debito');
                  }}
                >
                  + Nota Débito fiscal
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="min-h-[40px]"
                  onClick={() => {
                    setGuideOriginId(emittedInvoices[0] ? String(emittedInvoices[0].id) : '');
                    setGuideOpen(true);
                  }}
                >
                  + Guía despacho
                </Button>
              </div>
            )}
          </div>

          {documents.length === 0 ? (
            <StateView
              kind="empty"
              title="Sin documentos fiscales emitidos"
              description="Fiscaliza una venta completada o registra una guía de despacho para generar correlativos sin saltos."
            />
          ) : (
            <div className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-line-subtle bg-subtle font-semibold text-ink-secondary">
                      <th className="px-4 py-3">Nro. Fiscal</th>
                      <th className="px-4 py-3">Nro. Control</th>
                      <th className="px-4 py-3">Tipo</th>
                      <th className="px-4 py-3">Cliente / Origen</th>
                      <th className="px-4 py-3 text-right">Total Bs</th>
                      <th className="px-4 py-3">Estado</th>
                      <th className="px-4 py-3 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-subtle">
                    {documents.map((doc) => {
                      const badge = STATUS_BADGE[doc.estado_transmision];
                      const canRetry = ['error', 'contingencia_pendiente', 'pendiente'].includes(doc.estado_transmision);
                      return (
                        <tr key={doc.id} className="h-12 hover:bg-canvas">
                          <td className="px-4 py-2 font-mono font-semibold text-ink-primary">{doc.numero_documento}</td>
                          <td className="px-4 py-2 font-mono text-ink-secondary">{doc.numero_control || 'Pendiente'}</td>
                          <td className="px-4 py-2">{DOC_TYPE_LABELS[doc.tipo_documento]}</td>
                          <td className="px-4 py-2">
                            <span className="font-medium">{doc.cliente_nombre || 'Consumidor final'}</span>
                            {doc.numero_documento_origen && (
                              <span className="block font-mono text-[11px] text-ink-secondary">
                                Origen: {doc.numero_documento_origen} (Ctrl {doc.numero_control_origen})
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2 text-right font-semibold tabular-nums">{formatVES(doc.total_ves)}</td>
                          <td className="px-4 py-2"><StatusBadge variant={badge.variant}>{badge.label}</StatusBadge></td>
                          <td className="px-4 py-2 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  void fiscalApi.getDocumentDetail(doc.id).then((r) => setDetailDoc(r.data));
                                }}
                              >
                                Ver
                              </Button>
                              {canEmit && canRetry && (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  isLoading={retryingId === doc.id}
                                  onClick={() => void handleRetryDoc(doc.id)}
                                >
                                  Transmitir
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="divide-y divide-line-subtle p-3 sm:hidden">
                {documents.map((doc) => {
                  const badge = STATUS_BADGE[doc.estado_transmision];
                  return (
                    <div key={doc.id} className="py-2 first:pt-0 last:pb-0">
                      <DataCard
                        title={doc.numero_documento}
                        subtitle={`${DOC_TYPE_LABELS[doc.tipo_documento]} · Ctrl ${doc.numero_control || '—'}`}
                        badge={<StatusBadge variant={badge.variant}>{badge.label}</StatusBadge>}
                        fields={[
                          { label: 'Total Bs', value: formatVES(doc.total_ves) },
                          { label: 'Ref. USD', value: formatUSD(doc.total_usd), alignRight: true },
                        ]}
                        actions={
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => void fiscalApi.getDocumentDetail(doc.id).then((r) => setDetailDoc(r.data))}
                          >
                            Ver detalle
                          </Button>
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      ) : tab === 'libros' ? (
        <FiscalBooksAndArchivePanel mode="libros" canConfigure={canConfigure} />
      ) : tab === 'archivo' ? (
        <FiscalBooksAndArchivePanel mode="archivo" canConfigure={canConfigure} />
      ) : tab === 'contingencia' ? (
        <section className="space-y-4 rounded-lg border border-line-subtle bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-subtle pb-3">
            <div>
              <h2 className="text-[16px] font-bold text-ink-primary">Modo contingencia y cola de transmisión</h2>
              <p className="text-[13px] text-ink-secondary">
                Registra documentos emitidos manualmente en talonarios físicos autorizados durante cortes eléctricos/red y transmítelos al restablecer el servicio.
              </p>
            </div>
            {canEmit && (
              <Button
                variant="secondary"
                size="md"
                className="min-h-[44px]"
                leftIcon={<RefreshIcon size={16} />}
                isLoading={flushingQueue}
                disabled={pendingQueueCount === 0}
                onClick={() => void handleFlushQueue()}
              >
                Transmitir cola pendiente ({pendingQueueCount})
              </Button>
            )}
          </div>
          {pendingQueueCount === 0 ? (
            <StateView
              kind="empty"
              title="Cola de transmisión al día"
              description="No hay documentos de contingencia ni errores pendientes por enviar a la Imprenta Digital."
            />
          ) : (
            <ul className="divide-y divide-line-subtle rounded-md border border-line-subtle">
              {documents
                .filter((d) => ['error', 'contingencia_pendiente', 'pendiente'].includes(d.estado_transmision))
                .map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[13px]">
                    <div>
                      <p className="font-mono font-bold text-ink-primary">
                        {d.numero_documento} · Control {d.numero_control || 'sin asignar'}
                      </p>
                      <p className="text-[12px] text-ink-secondary">
                        {d.motivo_emision || d.ultimo_error || 'Pendiente de transmisión'}
                      </p>
                    </div>
                    {canEmit && (
                      <Button variant="secondary" size="sm" isLoading={retryingId === d.id} onClick={() => void handleRetryDoc(d.id)}>
                        Transmitir ahora
                      </Button>
                    )}
                  </li>
                ))}
            </ul>
          )}
        </section>
      ) : tab === 'series' ? (
        <section className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-line-subtle bg-subtle font-semibold text-ink-secondary">
                  <th className="px-4 py-3">Tipo</th>
                  <th className="px-4 py-3">Serie</th>
                  <th className="px-4 py-3">Prefijo</th>
                  <th className="px-4 py-3 text-right">Último correlativo</th>
                  <th className="px-4 py-3">Modo</th>
                  <th className="px-4 py-3">Rango control</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {series.map((s) => (
                  <tr key={s.id} className="h-12 hover:bg-canvas">
                    <td className="px-4 py-2 font-medium">{DOC_TYPE_LABELS[s.tipo_documento]}</td>
                    <td className="px-4 py-2 font-mono font-bold text-ink-primary">{s.codigo_serie}</td>
                    <td className="px-4 py-2 font-mono">{s.prefijo}</td>
                    <td className="px-4 py-2 text-right font-mono font-semibold tabular-nums">{s.ultimo_correlativo}</td>
                    <td className="px-4 py-2">
                      <StatusBadge variant={s.es_contingencia ? 'warning' : 'brand'}>
                        {s.es_contingencia ? 'Talonario contingencia' : 'Normal'}
                      </StatusBadge>
                    </td>
                    <td className="px-4 py-2 font-mono text-[12px] text-ink-secondary">
                      {s.rango_control_desde || s.rango_control_hasta
                        ? `${s.rango_control_desde ?? '—'} → ${s.rango_control_hasta ?? '—'}`
                        : 'Asignado por Imprenta'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="rounded-lg border border-line-subtle bg-surface p-5 sm:p-6">
          <form onSubmit={(e) => void handleSaveFiscalConfig(e)} className="max-w-2xl space-y-4">
            <h2 className="text-[16px] font-bold text-ink-primary">Adaptador de Imprenta Digital</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <SelectField
                label="Modalidad de emisión"
                value={modalidad}
                onChange={(e) => setModalidad(e.target.value)}
                options={[
                  { value: 'no_fiscal', label: 'No fiscal (solo interno)' },
                  { value: 'imprenta_digital', label: 'Imprenta Digital (SNAT/2024/000102)' },
                  { value: 'maquina_fiscal', label: 'Máquina Fiscal (SNAT/2018/0141)' },
                ]}
              />
              <SelectField
                label="Proveedor Imprenta Digital"
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                options={[
                  { value: 'sandbox_local', label: 'Sandbox local (pruebas offline)' },
                  { value: 'http_generico', label: 'Conector HTTPS genérico' },
                ]}
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <InputField label="RIF Imprenta Digital" value={imprentaRif} onChange={(e) => setImprentaRif(e.target.value)} />
              <InputField label="Prefijo de control (ej. 00)" value={controlPrefix} onChange={(e) => setControlPrefix(e.target.value)} />
            </div>
            <InputField
              label="URL HTTPS de la API (solo modo HTTPS genérico)"
              value={imprentaUrl}
              onChange={(e) => setImprentaUrl(e.target.value)}
              placeholder="https://api.imprenta-autorizada.ve/v1"
              hint="La clave secreta FISCAL_PRINTER_API_KEY se configura únicamente en backend/.env."
            />
            <InputField label="Providencia / autorización" value={imprentaProv} onChange={(e) => setImprentaProv(e.target.value)} />
            <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-md border border-line-subtle bg-canvas px-3 py-2 text-[14px]">
              <input type="checkbox" checked={contingencyActive} onChange={(e) => setContingencyActive(e.target.checked)} className="h-4 w-4" />
              <span>Modo contingencia activo (habilitar registro de talonarios físicos)</span>
            </label>
            {contingencyActive && (
              <InputField label="Motivo de contingencia" value={contingencyReason} onChange={(e) => setContingencyReason(e.target.value)} placeholder="Corte eléctrico / falla de red" />
            )}
            <div className="flex justify-end border-t border-line-subtle pt-4">
              <Button type="submit" variant="primary" size="md" className="min-h-[44px]" isLoading={savingConfig}>
                Guardar configuración fiscal
              </Button>
            </div>
          </form>
        </section>
      )}

      {/* Modal Emitir Factura Fiscal */}
      <FormModal
        isOpen={invoiceOpen}
        title="Emitir factura fiscal"
        subtitle="Genera correlativo fiscal independiente sin saltos y solicita número de control a la Imprenta Digital."
        onClose={() => setInvoiceOpen(false)}
        onSubmit={(e) => void handleEmitInvoice(e)}
        submitLabel="Emitir factura"
        isSubmitting={emittingInvoice}
        submitDisabled={!selectedSaleId}
      >
        <SelectField
          label="Venta completada"
          value={selectedSaleId}
          onChange={(e) => setSelectedSaleId(e.target.value)}
          options={recentSales.map((s) => ({
            value: String(s.id),
            label: `${s.numero_venta} — ${s.cliente_nombre || 'Consumidor final'} (${formatVES(s.total_ves)})`,
          }))}
        />
      </FormModal>

      {/* Modal NC / ND fiscal (FIS-06) */}
      <FormModal
        isOpen={noteMode !== null}
        title={noteMode ? `Emitir ${DOC_TYPE_LABELS[noteMode]}` : ''}
        subtitle="Vinculación obligatoria a factura fiscal y número de control de origen (SNAT/2026/00093)."
        onClose={() => setNoteMode(null)}
        onSubmit={(e) => void handleEmitNote(e)}
        submitLabel="Emitir nota fiscal"
        isSubmitting={savingNote}
        submitDisabled={Boolean(
          noteBaseError || !noteOriginId || !noteBaseUsd.trim() || !noteReason.trim(),
        )}
      >
        <SelectField
          label="Factura fiscal de origen"
          value={noteOriginId}
          onChange={(e) => setNoteOriginId(e.target.value)}
          options={emittedInvoices.map((inv) => ({
            value: String(inv.id),
            label: `${inv.numero_documento} (Ctrl ${inv.numero_control}) — ${inv.cliente_nombre || 'Consumidor final'}`,
          }))}
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <InputField
            label="Base imponible USD"
            inputMode="decimal"
            tabular
            value={noteBaseUsd}
            error={noteBaseError}
            onChange={(e) => setNoteBaseUsd(e.target.value)}
            placeholder="10.00"
          />
          <SelectField
            label="Alícuota IVA"
            value={noteIvaRate}
            onChange={(e) => setNoteIvaRate(e.target.value)}
            options={[
              { value: '16.0000', label: 'IVA General (16%)' },
              { value: '8.0000', label: 'IVA Reducido (8%)' },
              { value: '0.0000', label: 'Exento (0%)' },
            ]}
          />
        </div>
        <InputField label="Motivo fiscal" value={noteReason} onChange={(e) => setNoteReason(e.target.value)} placeholder="Ej. Devolución parcial o ajuste de precio" />
      </FormModal>

      {/* Modal Guía de Despacho (FIS-06) */}
      <FormModal
        isOpen={guideOpen}
        title="Emitir guía de despacho"
        subtitle="Documento fiscal para traslado de mercancía."
        onClose={() => setGuideOpen(false)}
        onSubmit={(e) => void handleEmitGuide(e)}
        submitLabel="Emitir guía"
        isSubmitting={savingGuide}
      >
        <SelectField
          label="Factura asociada (opcional)"
          value={guideOriginId}
          onChange={(e) => setGuideOriginId(e.target.value)}
          options={[
            { value: '', label: 'Sin factura vinculada (traslado propio)' },
            ...emittedInvoices.map((inv) => ({
              value: String(inv.id),
              label: `${inv.numero_documento} (Ctrl ${inv.numero_control})`,
            })),
          ]}
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <InputField label="RIF / CI destinatario" value={guideClientDoc} onChange={(e) => setGuideClientDoc(e.target.value)} />
          <InputField label="Destinatario" value={guideClientName} onChange={(e) => setGuideClientName(e.target.value)} />
        </div>
        <InputField label="Dirección de origen" value={guideOriginAddr} onChange={(e) => setGuideOriginAddr(e.target.value)} />
        <InputField label="Dirección de destino" value={guideDestAddr} onChange={(e) => setGuideDestAddr(e.target.value)} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <InputField label="Transportista" value={guideCarrier} onChange={(e) => setGuideCarrier(e.target.value)} />
          <InputField label="Placa" value={guidePlate} onChange={(e) => setGuidePlate(e.target.value)} />
          <InputField label="Conductor" value={guideDriver} onChange={(e) => setGuideDriver(e.target.value)} />
        </div>
        <InputField label="Descripción de la carga" value={guideCargo} onChange={(e) => setGuideCargo(e.target.value)} />
      </FormModal>

      {/* Modal Contingencia manual (FIS-03) */}
      <FormModal
        isOpen={contOpen}
        title="Registrar documento de contingencia"
        subtitle="Para emisiones en talonario físico autorizado durante fallas eléctricas o de red."
        onClose={() => setContOpen(false)}
        onSubmit={(e) => void handleRegisterContingency(e)}
        submitLabel="Encolar documento"
        isSubmitting={savingCont}
        submitDisabled={Boolean(
          contTotalError || !contControl.trim() || !contTotalUsd.trim(),
        )}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <SelectField
            label="Tipo"
            value={contType}
            onChange={(e) => setContType(e.target.value as FiscalDocType)}
            options={[
              { value: 'factura', label: 'Factura' },
              { value: 'nota_credito', label: 'Nota de crédito' },
              { value: 'nota_debito', label: 'Nota de débito' },
              { value: 'guia_despacho', label: 'Guía de despacho' },
            ]}
          />
          <InputField label="Nro. control talonario" value={contControl} onChange={(e) => setContControl(e.target.value)} placeholder="00-00000105" />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <InputField label="CI / RIF cliente" value={contClientDoc} onChange={(e) => setContClientDoc(e.target.value)} />
          <InputField label="Nombre cliente" value={contClientName} onChange={(e) => setContClientName(e.target.value)} />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <InputField
            label="Total USD (ref.)"
            inputMode="decimal"
            tabular
            value={contTotalUsd}
            error={contTotalError}
            onChange={(e) => setContTotalUsd(e.target.value)}
          />
          <SelectField
            label="Alícuota IVA"
            value={contIvaRate}
            onChange={(e) => setContIvaRate(e.target.value)}
            options={[
              { value: '16.0000', label: '16%' },
              { value: '8.0000', label: '8%' },
              { value: '0.0000', label: 'Exento' },
            ]}
          />
        </div>
        <InputField label="Motivo de contingencia" value={contReason} onChange={(e) => setContReason(e.target.value)} />
      </FormModal>

      {/* Modal Nueva Serie */}
      <FormModal
        isOpen={seriesOpen}
        title="Nueva serie fiscal"
        subtitle="Crea un correlativo independiente o registra el rango de un talonario de contingencia."
        onClose={() => setSeriesOpen(false)}
        onSubmit={(e) => void handleCreateSeries(e)}
        submitLabel="Crear serie"
        isSubmitting={savingSeries}
        submitDisabled={Boolean(
          seriesCodeError ||
            seriesRangeError ||
            !sCode.trim() ||
            !sPrefix.trim() ||
            (sIsCont && (!sFrom.trim() || !sTo.trim())),
        )}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <SelectField
            label="Tipo"
            value={sType}
            onChange={(e) => setSType(e.target.value as FiscalDocType)}
            options={[
              { value: 'factura', label: 'Factura' },
              { value: 'nota_credito', label: 'Nota crédito' },
              { value: 'nota_debito', label: 'Nota débito' },
              { value: 'guia_despacho', label: 'Guía despacho' },
            ]}
          />
          <InputField
            label="Código serie"
            value={sCode}
            error={seriesCodeError}
            onChange={(e) => setSCode(e.target.value.toUpperCase())}
            placeholder="B"
          />
          <InputField
            label="Prefijo"
            value={sPrefix}
            onChange={(e) => setSPrefix(e.target.value.toUpperCase())}
            placeholder="FACB-"
          />
        </div>
        <label className="flex min-h-[40px] cursor-pointer items-center gap-2 text-[13px]">
          <input type="checkbox" checked={sIsCont} onChange={(e) => setSIsCont(e.target.checked)} className="h-4 w-4" />
          <span>Serie de talonario físico de contingencia</span>
        </label>
        {sIsCont && (
          <div className="grid grid-cols-2 gap-3">
            <InputField
              label="Control desde"
              value={sFrom}
              error={seriesRangeError}
              onChange={(e) => setSFrom(e.target.value)}
              placeholder="00-00000001"
            />
            <InputField
              label="Control hasta"
              value={sTo}
              error={seriesRangeError}
              onChange={(e) => setSTo(e.target.value)}
              placeholder="00-00000500"
            />
          </div>
        )}
      </FormModal>

      {/* Modal Detalle y Conservación Digital */}
      <DialogShell
        isOpen={Boolean(detailDoc)}
        title={detailDoc ? `${DOC_TYPE_LABELS[detailDoc.tipo_documento]} ${detailDoc.numero_documento}` : ''}
        subtitle={detailDoc ? `Control: ${detailDoc.numero_control || 'Pendiente'} · Proveedor: ${detailDoc.proveedor_imprenta || '—'}` : ''}
        onClose={() => setDetailDoc(null)}
        maxWidthClass="max-w-[560px]"
      >
        {detailDoc && (
          <div className="max-h-[75vh] space-y-4 overflow-y-auto p-4 text-[13px] tabular-nums">
            <div className="grid grid-cols-2 gap-3 rounded-md border border-line-subtle bg-canvas p-3">
              <div>
                <p className="text-[11px] text-ink-secondary">Total Bs (histórico)</p>
                <p className="text-[16px] font-bold text-ink-primary">{formatVES(detailDoc.total_ves)}</p>
              </div>
              <div>
                <p className="text-[11px] text-ink-secondary">Código validación</p>
                <p className="truncate font-mono text-[12px] font-semibold text-ink-primary">
                  {detailDoc.codigo_validacion || 'Sin asignar'}
                </p>
              </div>
            </div>

            {detailDoc.numero_documento_origen && (
              <p className="rounded-md border border-line-subtle bg-subtle px-3 py-2 font-mono text-[12px]">
                Documento origen: <strong>{detailDoc.numero_documento_origen}</strong> · Control origen:{' '}
                <strong>{detailDoc.numero_control_origen}</strong>
              </p>
            )}

            <div className="space-y-1 text-[12px]">
              <p className="font-semibold text-ink-primary">Huella digital SHA-256 (conservación):</p>
              <p className="break-all rounded-md border border-line-subtle bg-canvas p-2 font-mono text-[11px] text-ink-secondary">
                {detailDoc.hash_sha256}
              </p>
            </div>

            {detailQrMatrix && (
              <div className="flex flex-col items-center gap-1 rounded-md border border-line-subtle bg-surface p-3">
                <svg viewBox={`0 0 ${detailQrMatrix.size + 4} ${detailQrMatrix.size + 4}`} className="h-28 w-28" role="img" aria-label="QR de validación fiscal">
                  {detailQrMatrix.modules.map((row, r) =>
                    row.map((dark, c) =>
                      dark ? <rect key={`${r}-${c}`} x={c + 2} y={r + 2} width="1" height="1" fill="currentColor" /> : null,
                    ),
                  )}
                </svg>
                <p className="break-all text-center font-mono text-[10px] text-ink-secondary">
                  {detailDoc.url_qr_validacion}
                </p>
              </div>
            )}

            {detailDoc.transmisiones && detailDoc.transmisiones.length > 0 && (
              <div className="space-y-1.5">
                <p className="font-semibold text-ink-primary">Bitácora de transmisión</p>
                <ul className="divide-y divide-line-subtle rounded-md border border-line-subtle text-[12px]">
                  {detailDoc.transmisiones.map((tr) => (
                    <li key={tr.id} className="flex justify-between gap-2 px-3 py-2">
                      <span>Intento #{tr.intento_numero} ({tr.proveedor})</span>
                      <StatusBadge variant={tr.estado === 'exitoso' ? 'success' : 'danger'}>
                        {tr.estado === 'exitoso' ? `HTTP ${tr.codigo_http ?? 200}` : tr.mensaje_error || 'Fallido'}
                      </StatusBadge>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </DialogShell>
    </div>
  );
}
