import { useEffect, useMemo, useState } from 'react';
import { ApiClientError, resolveMediaUrl } from '../../shared/api/client';
import {
  Button,
  ConfirmDialog,
  InputField,
  StatusBadge,
  useToast,
} from '../../shared/components';
import { convertImageUrlToEscPosBitmap, type ThermalBitmapResult } from '../../shared/printing/escposBitmap';
import {
  applyMerchantBrandTheme,
  evaluateBrandPalette,
  type MerchantBrandPalette,
} from '../../shared/utils/brandTheme';
import { settingsApi } from './settingsApi';
import type { BusinessProfilePreset, SettingsResponse } from './types';

export interface BrandProfilesPanelProps {
  canManageSettings: boolean;
  values: Record<string, unknown>;
  onSettingsUpdated: (next: SettingsResponse) => void;
  onBrandPaletteApplied: (palette: MerchantBrandPalette) => void;
}

const DEFAULT_PRIMARY = '#0A1136';
const DEFAULT_ACCENT = '#26D3B4';
const DEFAULT_INTERACTIVE = '#008BA5';

export function BrandProfilesPanel({
  canManageSettings,
  values,
  onSettingsUpdated,
  onBrandPaletteApplied,
}: BrandProfilesPanelProps) {
  const { showToast } = useToast();

  const [profiles, setProfiles] = useState<BusinessProfilePreset[]>([]);
  const [loadingProfiles, setLoadingProfiles] = useState(true);
  const [confirmProfile, setConfirmProfile] = useState<BusinessProfilePreset | null>(null);
  const [applyingProfile, setApplyingProfile] = useState(false);

  const activeProfileCode = String(values['perfil.rubro'] ?? 'general');
  const logoUrl = resolveMediaUrl(
    typeof values['comercio.ruta_logo'] === 'string' && values['comercio.ruta_logo'].trim() !== ''
      ? values['comercio.ruta_logo']
      : null,
  );

  // Paleta dinámica (PER-02)
  const [useCustom, setUseCustom] = useState<boolean>(
    Boolean(values['marca.usar_paleta_personalizada']),
  );
  const [primary, setPrimary] = useState<string>(
    String(values['marca.color_primario'] ?? DEFAULT_PRIMARY),
  );
  const [accent, setAccent] = useState<string>(
    String(values['marca.color_acento'] ?? DEFAULT_ACCENT),
  );
  const [interactive, setInteractive] = useState<string>(
    String(values['marca.color_interactivo'] ?? DEFAULT_INTERACTIVE),
  );
  const [thermalLogoEnabled, setThermalLogoEnabled] = useState<boolean>(
    Boolean(values['impresion.logo_termico_escpos']),
  );
  const [savingBrand, setSavingBrand] = useState(false);
  const [bitmapPreview, setBitmapPreview] = useState<ThermalBitmapResult | null>(null);
  const [bitmapError, setBitmapError] = useState<string | null>(null);

  useEffect(() => {
    setUseCustom(Boolean(values['marca.usar_paleta_personalizada']));
    setPrimary(String(values['marca.color_primario'] ?? DEFAULT_PRIMARY));
    setAccent(String(values['marca.color_acento'] ?? DEFAULT_ACCENT));
    setInteractive(String(values['marca.color_interactivo'] ?? DEFAULT_INTERACTIVE));
    setThermalLogoEnabled(Boolean(values['impresion.logo_termico_escpos']));
  }, [values]);

  useEffect(() => {
    const controller = new AbortController();
    settingsApi
      .listBusinessProfiles(controller.signal)
      .then((res) => setProfiles(res.data))
      .catch(() => {
        // Mantiene lista vacía sin bloquear el resto de la pestaña
      })
      .finally(() => setLoadingProfiles(false));
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!logoUrl) {
      setBitmapPreview(null);
      setBitmapError(null);
      return;
    }
    let cancelled = false;
    setBitmapError(null);
    convertImageUrlToEscPosBitmap(logoUrl, 320, 175)
      .then((res) => {
        if (!cancelled) setBitmapPreview(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setBitmapPreview(null);
          setBitmapError(
            err instanceof Error ? err.message : 'No se pudo generar la vista monocromática.',
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [logoUrl]);

  const evaluation = useMemo(
    () => evaluateBrandPalette(primary, accent, interactive),
    [primary, accent, interactive],
  );

  const handleApplyProfile = async (profile: BusinessProfilePreset) => {
    setApplyingProfile(true);
    try {
      const res = await settingsApi.applyBusinessProfile(profile.codigo);
      onSettingsUpdated(res.data.configuracion);
      showToast(`Perfil "${profile.nombre}" aplicado`, 'success');
      setConfirmProfile(null);
    } catch (err) {
      showToast(
        err instanceof ApiClientError ? err.message : 'No se pudo aplicar el perfil.',
        'error',
      );
    } finally {
      setApplyingProfile(false);
    }
  };

  const handleSavePalette = async () => {
    if (useCustom && !evaluation.meetsWcagAa) {
      showToast('Corrige los colores marcados para cumplir contraste WCAG AA.', 'warning');
      return;
    }

    setSavingBrand(true);
    try {
      const res = await settingsApi.updateValues({
        'marca.usar_paleta_personalizada': useCustom,
        'marca.color_primario': evaluation.normalizedPrimary,
        'marca.color_acento': evaluation.normalizedAccent,
        'marca.color_interactivo': evaluation.normalizedInteractive,
        'impresion.logo_termico_escpos': thermalLogoEnabled,
      });
      onSettingsUpdated(res.data);

      const nextPalette: MerchantBrandPalette = {
        usar_paleta_personalizada: useCustom,
        color_primario: evaluation.normalizedPrimary,
        color_acento: evaluation.normalizedAccent,
        color_interactivo: evaluation.normalizedInteractive,
        fg_primario: evaluation.fgPrimary,
        fg_acento: evaluation.fgAccent,
      };
      applyMerchantBrandTheme(nextPalette);
      onBrandPaletteApplied(nextPalette);
      showToast('Identidad visual guardada', 'success');
    } catch (err) {
      showToast(
        err instanceof ApiClientError
          ? err.message
          : 'No fue posible guardar la identidad visual.',
        'error',
      );
    } finally {
      setSavingBrand(false);
    }
  };

  const handleResetToDmr = () => {
    setUseCustom(false);
    setPrimary(DEFAULT_PRIMARY);
    setAccent(DEFAULT_ACCENT);
    setInteractive(DEFAULT_INTERACTIVE);
  };

  return (
    <div className="space-y-6">
      {/* PER-01: Presets por rubro */}
      <section className="rounded-lg border border-line-subtle bg-surface p-5 sm:p-6">
        <div className="mb-4 border-b border-line-subtle pb-3">
          <h2 className="text-[16px] font-bold text-ink-primary">
            Perfiles por rubro comercial
          </h2>
          <p className="text-[13px] text-ink-secondary">
            Aplica una plantilla inicial con moneda protagonista, fraccionados, control de stock, garantías y redondeo práctico.
          </p>
        </div>

        {loadingProfiles ? (
          <p className="text-[13px] text-ink-secondary">Cargando perfiles disponibles…</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {profiles.map((profile) => {
              const isActive = activeProfileCode === profile.codigo;
              const cfg = profile.configuraciones;
              return (
                <article
                  key={profile.codigo}
                  className={`flex flex-col justify-between gap-3 rounded-lg border p-4 ${
                    isActive
                      ? 'border-line-focus bg-brand-tint'
                      : 'border-line-subtle bg-canvas'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-[15px] font-bold text-ink-primary">{profile.nombre}</h3>
                      {isActive && <StatusBadge variant="brand">Activo</StatusBadge>}
                    </div>
                    <p className="text-[13px] text-ink-secondary">{profile.descripcion}</p>
                    <ul className="mt-2 space-y-1 text-[12px] text-ink-secondary tabular-nums">
                      <li>
                        Moneda protagonista:{' '}
                        <strong className="text-ink-primary">
                          {String(cfg['perfil.moneda_protagonista'] ?? 'USD')}
                        </strong>
                      </li>
                      <li>
                        Fraccionados:{' '}
                        <strong className="text-ink-primary">
                          {cfg['perfil.permitir_fraccionados'] ? 'Sí (kg, lt, m)' : 'No'}
                        </strong>
                      </li>
                      <li>
                        Stock negativo:{' '}
                        <strong className="text-ink-primary">
                          {cfg['pos.permitir_inventario_negativo'] ? 'Permitido con alerta' : 'Estricto'}
                        </strong>
                      </li>
                      <li>
                        Redondeo efectivo Bs:{' '}
                        <strong className="text-ink-primary">
                          {String(cfg['caja.redondeo_efectivo_ves'] ?? '0') === '0'
                            ? 'Exacto'
                            : `${String(cfg['caja.redondeo_efectivo_ves'])} Bs`}
                        </strong>
                      </li>
                    </ul>
                  </div>

                  {canManageSettings && (
                    <Button
                      type="button"
                      variant={isActive ? 'secondary' : 'primary'}
                      size="md"
                      className="min-h-[44px] w-full"
                      disabled={applyingProfile}
                      onClick={() => setConfirmProfile(profile)}
                    >
                      {isActive ? 'Reaplicar perfil' : 'Aplicar perfil'}
                    </Button>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* PER-02: Identidad visual dinámica + logo térmico ESC/POS */}
      <section className="rounded-lg border border-line-subtle bg-surface p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-line-subtle pb-3">
          <div>
            <h2 className="text-[16px] font-bold text-ink-primary">
              Identidad visual y logotipo térmico
            </h2>
            <p className="text-[13px] text-ink-secondary">
              Personaliza únicamente los colores de acción y acento conservando neutros, tipografía y accesibilidad WCAG AA.
            </p>
          </div>
          <StatusBadge variant={evaluation.meetsWcagAa ? 'success' : 'danger'}>
            {evaluation.meetsWcagAa ? 'Contraste WCAG AA OK' : 'Revisar contraste'}
          </StatusBadge>
        </div>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-5">
            <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-md border border-line-subtle bg-canvas px-3 py-2 text-[14px] text-ink-primary">
              <input
                type="checkbox"
                checked={useCustom}
                onChange={(e) => setUseCustom(e.target.checked)}
                disabled={!canManageSettings}
                className="h-4 w-4 rounded-xs border border-line-strong"
              />
              <span>Usar paleta personalizada del comercio (en lugar de la base DMR)</span>
            </label>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Selector color primario"
                    value={evaluation.normalizedPrimary}
                    onChange={(e) => setPrimary(e.target.value.toUpperCase())}
                    disabled={!canManageSettings || !useCustom}
                    className="h-11 w-11 shrink-0 cursor-pointer rounded-md border border-line-strong bg-surface p-0.5 disabled:opacity-50"
                  />
                  <div className="min-w-0 flex-1">
                    <InputField
                      label="Color primario"
                      value={primary}
                      maxLength={7}
                      onChange={(e) => setPrimary(e.target.value.toUpperCase())}
                      error={useCustom ? evaluation.errors['marca.color_primario'] || null : null}
                      disabled={!canManageSettings || !useCustom}
                      tabular
                    />
                  </div>
                </div>
                <p className="text-[11px] text-ink-secondary tabular-nums">
                  Contraste con texto: <strong>{evaluation.contrastPrimary.toFixed(2)}:1</strong>
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Selector color de acento"
                    value={evaluation.normalizedAccent}
                    onChange={(e) => setAccent(e.target.value.toUpperCase())}
                    disabled={!canManageSettings || !useCustom}
                    className="h-11 w-11 shrink-0 cursor-pointer rounded-md border border-line-strong bg-surface p-0.5 disabled:opacity-50"
                  />
                  <div className="min-w-0 flex-1">
                    <InputField
                      label="Color de acento"
                      value={accent}
                      maxLength={7}
                      onChange={(e) => setAccent(e.target.value.toUpperCase())}
                      error={useCustom ? evaluation.errors['marca.color_acento'] || null : null}
                      disabled={!canManageSettings || !useCustom}
                      tabular
                    />
                  </div>
                </div>
                <p className="text-[11px] text-ink-secondary tabular-nums">
                  Contraste con texto: <strong>{evaluation.contrastAccent.toFixed(2)}:1</strong>
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Selector color interactivo"
                    value={evaluation.normalizedInteractive}
                    onChange={(e) => setInteractive(e.target.value.toUpperCase())}
                    disabled={!canManageSettings || !useCustom}
                    className="h-11 w-11 shrink-0 cursor-pointer rounded-md border border-line-strong bg-surface p-0.5 disabled:opacity-50"
                  />
                  <div className="min-w-0 flex-1">
                    <InputField
                      label="Color interactivo"
                      value={interactive}
                      maxLength={7}
                      onChange={(e) => setInteractive(e.target.value.toUpperCase())}
                      error={useCustom ? evaluation.errors['marca.color_interactivo'] || null : null}
                      disabled={!canManageSettings || !useCustom}
                      tabular
                    />
                  </div>
                </div>
                <p className="text-[11px] text-ink-secondary tabular-nums">
                  Sobre blanco: <strong>{evaluation.contrastInteractive.toFixed(2)}:1</strong>
                </p>
              </div>
            </div>

            <div className="space-y-3 border-t border-line-subtle pt-4">
              <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-md border border-line-subtle bg-canvas px-3 py-2 text-[14px] text-ink-primary">
                <input
                  type="checkbox"
                  checked={thermalLogoEnabled}
                  onChange={(e) => setThermalLogoEnabled(e.target.checked)}
                  disabled={!canManageSettings}
                  className="h-4 w-4 rounded-xs border border-line-strong"
                />
                <span>Imprimir logotipo monocromático ESC/POS (mapa de bits) en tickets térmicos</span>
              </label>

              {bitmapError && (
                <p className="text-[12px] text-status-warning">{bitmapError}</p>
              )}

              {bitmapPreview ? (
                <div className="flex flex-wrap items-center gap-4 rounded-md border border-line-subtle bg-canvas p-3">
                  <div className="flex h-16 w-40 items-center justify-center rounded-sm border border-line-subtle bg-surface p-1.5">
                    <img
                      src={bitmapPreview.previewDataUrl}
                      alt="Vista previa monocromática ESC/POS del logotipo"
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                  <div className="text-[12px] text-ink-secondary tabular-nums">
                    <p className="font-semibold text-ink-primary">Conversión térmica lista (1 bit)</p>
                    <p>
                      Resolución raster: {bitmapPreview.width} × {bitmapPreview.height} px ({bitmapPreview.widthBytes} bytes/fila)
                    </p>
                    <p>Compatible con comando ESC/POS GS v 0 en impresoras 80 mm / 58 mm.</p>
                  </div>
                </div>
              ) : (
                <p className="text-[12px] text-ink-secondary">
                  Sube un logotipo en la pestaña Comercio y operación para previsualizar su mapa de bits térmico.
                </p>
              )}
            </div>

            {canManageSettings && (
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line-subtle pt-4">
                <Button
                  type="button"
                  variant="ghost"
                  size="md"
                  className="min-h-[44px]"
                  onClick={handleResetToDmr}
                  disabled={savingBrand}
                >
                  Restablecer base DMR
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  className="min-h-[44px]"
                  isLoading={savingBrand}
                  onClick={() => void handleSavePalette()}
                >
                  Guardar identidad
                </Button>
              </div>
            )}
          </div>

          <aside className="flex flex-col gap-3 self-start rounded-lg border border-line-subtle bg-canvas p-4">
            <h3 className="text-[13px] font-semibold text-ink-primary">Vista previa de marca</h3>
            <div className="overflow-hidden rounded-md border border-line-subtle bg-surface">
              <div
                className="px-4 py-3 text-[13px] font-bold"
                style={{
                  backgroundColor: useCustom ? evaluation.normalizedPrimary : undefined,
                  color: useCustom ? evaluation.fgPrimary : undefined,
                }}
              >
                {String(values['comercio.nombre'] ?? 'Mostra')}
              </div>
              <div className="space-y-3 p-4">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="text-ink-secondary">Enlace / total Bs</span>
                  <span
                    className="font-bold tabular-nums"
                    style={{ color: useCustom ? evaluation.normalizedInteractive : undefined }}
                  >
                    Bs. 521,89
                  </span>
                </div>
                <div
                  className="flex h-10 items-center justify-center rounded-md text-[13px] font-semibold"
                  style={{
                    backgroundColor: useCustom ? evaluation.normalizedPrimary : undefined,
                    color: useCustom ? evaluation.fgPrimary : undefined,
                  }}
                >
                  Botón principal (CTA)
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className="inline-block rounded-sm px-2 py-0.5 text-[11px] font-bold"
                    style={{
                      backgroundColor: useCustom ? evaluation.normalizedAccent : undefined,
                      color: useCustom ? evaluation.fgAccent : undefined,
                    }}
                  >
                    Acento puntual
                  </span>
                  <span className="text-[11px] text-ink-secondary">Regla 85 / 12 / 3</span>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </section>

      <ConfirmDialog
        isOpen={confirmProfile !== null}
        title={confirmProfile ? `Aplicar perfil ${confirmProfile.nombre}` : ''}
        description={
          confirmProfile
            ? 'Se actualizarán las preferencias de moneda protagonista, fraccionados, inventario negativo, garantías y redondeo de efectivo Bs según este rubro. Puedes ajustarlas después manualmente.'
            : ''
        }
        confirmLabel="Aplicar perfil"
        variant="primary"
        isConfirming={applyingProfile}
        onCancel={() => setConfirmProfile(null)}
        onConfirm={() => {
          if (confirmProfile) void handleApplyProfile(confirmProfile);
        }}
      />
    </div>
  );
}
