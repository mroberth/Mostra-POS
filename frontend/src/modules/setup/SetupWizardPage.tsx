import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  Button,
  CheckIcon,
  DmrAttribution,
  DocumentField,
  formatVePhoneDisplay,
  ImageIcon,
  InputField,
  joinDocumentString,
  packVePhone,
  PhoneVeField,
  splitDocumentString,
  splitVePhone,
  StatusBadge,
  StoreMark,
  useToast,
  validateOptionalVePhone,
  type DocumentType,
  type VePhonePrefix,
} from '../../design-system';
import { ApiClientError, resolveMediaUrl } from '../../shared/api/client';
import { settingsApi } from '../../shared/api/settingsApi';
import { useRouter } from '../../shared/router/Router';
import {
  prepareSingleWebpFormData,
  validateImageFile,
} from '../../shared/utils/imageWebp';
import { useAuth } from '../auth/AuthContext';
import {
  SetupStep2BcvTaxes,
  SetupStep3AdminCash,
  SetupStep4Printer,
  SetupStep5Products,
} from './SetupWizardSteps';

const SETUP_COMPLETED_KEY = 'mostra_v2_setup_completed';

interface Step1FormState {
  nombreComercial: string;
  rif: string;
  razonSocial: string;
  telefono: string;
  direccionFiscal: string;
  pieTicket: string;
}

interface Step1Errors {
  nombreComercial?: string;
  rif?: string;
  telefono?: string;
  direccionFiscal?: string;
  pieTicket?: string;
  logo?: string;
}

const WIZARD_STEPS = [
  { id: 1, label: '1. Datos del negocio', shortSuffix: '' },
  { id: 2, label: '2. Tasa BCV e impuestos', shortSuffix: '' },
  { id: 3, label: '3. Admin y caja', shortSuffix: '' },
  { id: 4, label: '4. Impresora', shortSuffix: ' (Opcional)' },
  { id: 5, label: '5. Productos', shortSuffix: ' (Opcional)' },
] as const;

const DRAFT_STORAGE_KEY = 'mostra_v2_setup_step1_draft';

function normalizeRifInput(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20);
}

function validateStep1(state: Step1FormState): Step1Errors {
  const errors: Step1Errors = {};

  const nombre = state.nombreComercial.trim();
  if (!nombre) {
    errors.nombreComercial = 'El nombre comercial es obligatorio.';
  } else if (nombre.length > 120) {
    errors.nombreComercial = 'No puede exceder 120 caracteres.';
  }

  const rifParts = splitDocumentString(state.rif, 'J', { allowCheckDash: true });
  if (rifParts.number && !/^[A-Z0-9]{6,12}(-\d)?$/i.test(rifParts.number)) {
    errors.rif = 'Ingresa un número válido (ej. 12345678-9 o 12345678).';
  }

  const phoneErr = validateOptionalVePhone(state.telefono);
  if (phoneErr) {
    errors.telefono = phoneErr;
  }

  if (state.direccionFiscal.trim().length > 255) {
    errors.direccionFiscal = 'La dirección fiscal no puede exceder 255 caracteres.';
  }

  if (state.pieTicket.trim().length > 500) {
    errors.pieTicket = 'El pie del ticket no puede exceder 500 caracteres.';
  }

  return errors;
}

function loadInitialDraft(fallback: {
  nombre: string;
  rif: string;
  razon_social: string;
  telefono: string;
  direccion: string;
  pie_ticket: string;
}): Step1FormState {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Step1FormState>;
        return {
          nombreComercial: parsed.nombreComercial ?? fallback.nombre,
          rif: parsed.rif ?? fallback.rif,
          razonSocial: parsed.razonSocial ?? fallback.razon_social,
          telefono: parsed.telefono ?? fallback.telefono,
          direccionFiscal: parsed.direccionFiscal ?? fallback.direccion,
          pieTicket: parsed.pieTicket ?? fallback.pie_ticket,
        };
      }
    } catch {
      // Continuar con valores por defecto
    }
  }

  return {
    nombreComercial: fallback.nombre || '',
    rif: fallback.rif || '',
    razonSocial: fallback.razon_social || '',
    telefono: fallback.telefono || '',
    direccionFiscal: fallback.direccion || '',
    pieTicket: fallback.pie_ticket || 'Gracias por su compra · Vuelva pronto',
  };
}

/**
 * Asistente de primera vez (01-asistente-primera-vez.png).
 * Paso 1 completamente funcional: carga y conversion WebP de logo, validacion en tiempo real,
 * vista previa en vivo (Cabecera Login/Caja + Encabezado ticket 80 mm) y guardado contra API.
 */
export function SetupWizardPage() {
  const { user, branding, updateBrandingPreview, refreshBranding } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [currentStep, setCurrentStep] = useState<number>(1);
  const [step1Completed, setStep1Completed] = useState<boolean>(false);
  const [wizardLocked, setWizardLocked] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(SETUP_COMPLETED_KEY) === 'true';
  });
  const [form, setForm] = useState<Step1FormState>(() => loadInitialDraft(branding));
  const [rifDocType, setRifDocType] = useState<DocumentType>(
    () => splitDocumentString(loadInitialDraft(branding).rif, 'J', { allowCheckDash: true }).type,
  );
  const [phonePrefix, setPhonePrefix] = useState<VePhonePrefix>(
    () => splitVePhone(loadInitialDraft(branding).telefono, '0412').prefix,
  );
  const [errors, setErrors] = useState<Step1Errors>({});
  const [saving, setSaving] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const [selectedLogoFile, setSelectedLogoFile] = useState<File | null>(null);
  const [localLogoPreviewUrl, setLocalLogoPreviewUrl] = useState<string | null>(null);
  const [removedLogo, setRemovedLogo] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Precargar configuraciones reales si hay sesion admin activa
  useEffect(() => {
    if (user?.rol_codigo !== 'admin') return;
    const controller = new AbortController();

    void settingsApi
      .getAll(controller.signal)
      .then((res) => {
        const vals = res.data.valores;
        const loadedRif = typeof vals['comercio.rif'] === 'string' ? vals['comercio.rif'] : '';
        if (loadedRif) {
          setRifDocType(splitDocumentString(loadedRif, 'J', { allowCheckDash: true }).type);
        }
        const loadedPhone =
          typeof vals['comercio.telefono'] === 'string' ? vals['comercio.telefono'] : '';
        if (loadedPhone) {
          setPhonePrefix(splitVePhone(loadedPhone, '0412').prefix);
        }
        setForm((prev) => ({
          nombreComercial:
            typeof vals['comercio.nombre'] === 'string' && vals['comercio.nombre'].trim()
              ? vals['comercio.nombre']
              : prev.nombreComercial,
          rif: typeof vals['comercio.rif'] === 'string' ? vals['comercio.rif'] : prev.rif,
          razonSocial: prev.razonSocial,
          telefono:
            typeof vals['comercio.telefono'] === 'string' ? vals['comercio.telefono'] : prev.telefono,
          direccionFiscal:
            typeof vals['comercio.direccion'] === 'string'
              ? vals['comercio.direccion']
              : prev.direccionFiscal,
          pieTicket:
            typeof vals['impresion.pie_ticket'] === 'string' && vals['impresion.pie_ticket'].trim()
              ? vals['impresion.pie_ticket']
              : prev.pieTicket,
        }));
      })
      .catch(() => {});

    return () => controller.abort();
  }, [user?.rol_codigo]);

  useEffect(() => {
    return () => {
      if (localLogoPreviewUrl && localLogoPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(localLogoPreviewUrl);
      }
    };
  }, [localLogoPreviewUrl]);

  const effectiveLogoUrl = removedLogo
    ? null
    : localLogoPreviewUrl ?? resolveMediaUrl(branding.ruta_logo);

  const previewName = form.nombreComercial.trim() || 'Tu Comercio C.A.';
  const rifParts = splitDocumentString(form.rif, rifDocType, { allowCheckDash: true });
  const phoneParts = splitVePhone(form.telefono, phonePrefix);
  const previewRif = joinDocumentString(rifDocType, rifParts.number) || 'J-12345678-9';
  const previewAddress =
    form.direccionFiscal.trim() || 'Av. 20 entre calles 32 y 33, Barquisimeto, Lara';
  const previewPhone = formatVePhoneDisplay(form.telefono) || '0414-5551234';
  const previewFooter = form.pieTicket.trim() || 'Gracias por su compra · Vuelva pronto';

  const handleFieldChange = (field: keyof Step1FormState, value: string) => {
    const nextValue = field === 'rif' ? normalizeRifInput(value) : value;
    setForm((prev) => {
      const next = { ...prev, [field]: nextValue };
      try {
        window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignorar limite de almacenamiento
      }
      return next;
    });

    if (errors[field as keyof Step1Errors]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  const applyLogoFile = (file: File | null) => {
    if (!file) return;
    const validationErr = validateImageFile(file);
    if (validationErr) {
      setErrors((prev) => ({ ...prev, logo: validationErr }));
      return;
    }

    if (localLogoPreviewUrl && localLogoPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(localLogoPreviewUrl);
    }

    setErrors((prev) => ({ ...prev, logo: undefined }));
    setSelectedLogoFile(file);
    setRemovedLogo(false);
    setLocalLogoPreviewUrl(URL.createObjectURL(file));
  };

  const handleFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    applyLogoFile(file);
    event.target.value = '';
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0] ?? null;
    applyLogoFile(file);
  };

  const handleStep1Submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (saving) return;

    const validationErrors = validateStep1(form);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      notify({
        variant: 'warning',
        title: 'Revisa los datos del negocio',
        description: 'Corrige los campos resaltados antes de continuar.',
      });
      return;
    }

    setErrors({});
    setSaving(true);

    try {
      let savedLogoPath: string | null = removedLogo ? null : branding.ruta_logo;

      if (user?.rol_codigo === 'admin') {
        const valuesPayload: Record<string, unknown> = {
          'comercio.nombre': form.nombreComercial.trim(),
          'comercio.rif': form.rif.trim(),
          'comercio.telefono': form.telefono.trim(),
          'comercio.direccion': form.direccionFiscal.trim(),
          'impresion.pie_ticket': form.pieTicket.trim() || 'Gracias por su compra',
        };
        if (removedLogo && !selectedLogoFile) {
          valuesPayload['comercio.ruta_logo'] = null;
        }

        await settingsApi.updateValues(valuesPayload);

        if (selectedLogoFile) {
          const webpFormData = await prepareSingleWebpFormData(selectedLogoFile, 'logo', 320);
          const uploadRes = await settingsApi.uploadLogo(webpFormData);
          savedLogoPath = uploadRes.data.ruta_logo;
        }

        await refreshBranding();
      } else {
        // Modo pre-login / borrador inicial: persiste en navegador y refleja identidad de marca
        if (selectedLogoFile) {
          savedLogoPath = localLogoPreviewUrl;
        }
      }

      updateBrandingPreview({
        nombre: form.nombreComercial.trim(),
        rif: form.rif.trim(),
        razon_social: form.razonSocial.trim(),
        telefono: form.telefono.trim(),
        direccion: form.direccionFiscal.trim(),
        pie_ticket: form.pieTicket.trim() || 'Gracias por su compra · Vuelva pronto',
        ruta_logo: savedLogoPath,
      });

      setStep1Completed(true);
      notify({
        variant: 'success',
        title: 'Datos del negocio guardados',
        description:
          user?.rol_codigo === 'admin'
            ? 'La identidad de tu tienda se actualizó en el servidor local.'
            : 'Borrador guardado localmente. Inicia sesión como Admin para sincronizarlo en el servidor.',
      });
      setCurrentStep(2);
    } catch (error) {
      const message =
        error instanceof ApiClientError || error instanceof Error
          ? error.message
          : 'No se pudieron guardar los datos del negocio.';
      notify({
        variant: 'error',
        title: 'Error al guardar datos del negocio',
        description: message,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas flex flex-col">
      {/* Cabecera superior del asistente */}
      <header className="h-16 bg-surface border-b border-border-subtle px-4 sm:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 rounded-[var(--radius-md)] bg-brand-primary text-brand-primary-fg font-bold text-[15px] flex items-center justify-center shrink-0">
            M
          </div>
          <span className="text-[16px] font-bold text-ink-primary">Mostra</span>
          <StatusBadge variant="mint" className="hidden sm:inline-flex">
            Configuración inicial
          </StatusBadge>
        </div>

        <p className="text-[12px] font-mono text-ink-muted tabular-nums shrink-0">
          Paso {currentStep} de 5<span className="hidden sm:inline"> · ~4 min</span>
        </p>
      </header>

      {/* Stepper horizontal de 5 pasos */}
      <div className="bg-surface border-b border-border-subtle px-4 sm:px-6 py-3 overflow-x-auto">
        <ol className="max-w-[1160px] mx-auto flex items-center justify-between gap-1.5 xl:gap-2 min-w-max sm:min-w-0">
          {WIZARD_STEPS.map((step, index) => {
            const isCurrent = step.id === currentStep;
            const isDone = step.id === 1 && step1Completed && currentStep > 1;
            const canClick = step.id === 1 || step1Completed;

            return (
              <li key={step.id} className="flex items-center flex-1 last:flex-none gap-1.5 xl:gap-2">
                <button
                  type="button"
                  disabled={!canClick}
                  onClick={() => setCurrentStep(step.id)}
                  className={[
                    'inline-flex items-center gap-1.5 rounded-full px-2.5 xl:px-3.5 py-1.5 text-[11px] xl:text-[12px] font-mono font-semibold whitespace-nowrap transition-colors',
                    isCurrent
                      ? 'bg-brand-primary text-brand-primary-fg'
                      : isDone
                        ? 'bg-brand-accent-soft text-brand-interactive hover:bg-selected cursor-pointer'
                        : canClick
                          ? 'text-ink-secondary hover:bg-subtle cursor-pointer'
                          : 'text-ink-muted cursor-default',
                  ].join(' ')}
                >
                  {isDone && <CheckIcon size={14} />}
                  <span>
                    {step.label}
                    {step.shortSuffix && (
                      <span className="hidden xl:inline">{step.shortSuffix}</span>
                    )}
                  </span>
                </button>
                {index < WIZARD_STEPS.length - 1 && (
                  <div className="h-px flex-1 bg-border-subtle min-w-[8px] xl:min-w-[20px]" />
                )}
              </li>
            );
          })}
        </ol>
      </div>

      {/* Cuerpo principal */}
      <main className="flex-1 w-full max-w-[1160px] mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {wizardLocked ? (
          <section className="max-w-xl mx-auto rounded-[var(--radius-xl)] border border-border-subtle bg-surface p-7 space-y-5 text-center">
            <StatusBadge variant="success" dot>
              Configuración inicial completada
            </StatusBadge>
            <div className="space-y-1.5">
              <h1 className="text-[22px] font-bold text-ink-primary">
                El asistente ya está bloqueado
              </h1>
              <p className="text-[14px] text-ink-secondary">
                {previewName} ya completó su configuración inicial. Para realizar cambios, usa el
                módulo de Configuración dentro de Gestión.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <Button
                variant="primary"
                rightIcon={<ArrowRightIcon size={16} />}
                onClick={() =>
                  navigate(user?.rol_codigo === 'admin' ? '/gestion/configuracion' : '/login')
                }
              >
                {user?.rol_codigo === 'admin' ? 'Ir a Configuración' : 'Ir a iniciar sesión'}
              </Button>
              {user?.rol_codigo === 'admin' && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    window.localStorage.removeItem(SETUP_COMPLETED_KEY);
                    setWizardLocked(false);
                  }}
                >
                  Reabrir asistente
                </Button>
              )}
            </div>
          </section>
        ) : currentStep === 1 ? (
          <form
            id="setup-step-1-form"
            onSubmit={(e) => void handleStep1Submit(e)}
            noValidate
            className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_368px] gap-6 items-start"
          >
            {/* Columna izquierda: Datos de tu negocio */}
            <section className="rounded-[var(--radius-xl)] border border-border-subtle bg-surface p-6 sm:p-7">
              <div className="mb-5">
                <h1 className="text-[22px] font-bold tracking-tight text-ink-primary leading-tight">
                  Datos de tu negocio
                </h1>
                <p className="mt-1 text-[13px] text-ink-secondary">
                  Esta información aparecerá en el inicio de sesión, tickets y reportes.
                </p>
              </div>

              {/* Zona de carga de logo de la tienda */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                className={[
                  'rounded-[var(--radius-lg)] border border-dashed p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors',
                  dragActive
                    ? 'border-brand-interactive bg-selected/60'
                    : errors.logo
                      ? 'border-border-error bg-status-danger-bg/30'
                      : 'border-border-strong bg-canvas/70',
                ].join(' ')}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  {effectiveLogoUrl ? (
                    <div className="h-12 w-12 rounded-[var(--radius-md)] border border-border-subtle bg-surface p-1 flex items-center justify-center overflow-hidden shrink-0">
                      <img
                        src={effectiveLogoUrl}
                        alt="Vista previa del logo"
                        className="h-full w-full object-contain"
                      />
                    </div>
                  ) : (
                    <div className="h-12 w-12 rounded-[var(--radius-md)] border border-border-subtle bg-surface text-brand-interactive flex items-center justify-center shrink-0">
                      <ImageIcon size={20} />
                    </div>
                  )}

                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-ink-primary">
                      Subir logo de la tienda
                    </p>
                    <p className="text-[12px] text-ink-muted truncate">
                      {selectedLogoFile
                        ? `Archivo listo: ${selectedLogoFile.name}`
                        : 'PNG, JPG o WebP · Se usa en Login, caja y tickets (si lo omites, usaremos sus iniciales).'}
                    </p>
                    {errors.logo && (
                      <p role="alert" className="text-[12px] font-medium text-status-danger mt-1">
                        {errors.logo}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleFileInput}
                    className="hidden"
                  />
                  {effectiveLogoUrl && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setSelectedLogoFile(null);
                        setLocalLogoPreviewUrl(null);
                        setRemovedLogo(true);
                      }}
                    >
                      Quitar
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Elegir archivo
                  </Button>
                </div>
              </div>

              {/* Campos del formulario */}
              <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <InputField
                  label="Nombre comercial"
                  required
                  placeholder="Comercial Lara C.A."
                  value={form.nombreComercial}
                  onChange={(e) => handleFieldChange('nombreComercial', e.target.value)}
                  error={errors.nombreComercial}
                />

                <DocumentField
                  docType={rifDocType}
                  docNumber={rifParts.number}
                  docTypes={['J', 'G', 'V', 'E', 'P']}
                  numberLabel="RIF"
                  allowCheckDash
                  onDocTypeChange={(nextType: DocumentType) => {
                    setRifDocType(nextType);
                    handleFieldChange('rif', joinDocumentString(nextType, rifParts.number));
                  }}
                  onDocNumberChange={(nextNumber) => {
                    handleFieldChange('rif', joinDocumentString(rifDocType, nextNumber));
                  }}
                  error={errors.rif}
                />

                <InputField
                  label="Razón social"
                  placeholder="Comercial Lara, Compañía Anónima"
                  value={form.razonSocial}
                  onChange={(e) => handleFieldChange('razonSocial', e.target.value)}
                />

                <PhoneVeField
                  prefix={phonePrefix}
                  number={phoneParts.number}
                  onPrefixChange={(nextPrefix) => {
                    setPhonePrefix(nextPrefix);
                    handleFieldChange('telefono', packVePhone(nextPrefix, phoneParts.number));
                  }}
                  onNumberChange={(nextNum) => {
                    handleFieldChange('telefono', packVePhone(phonePrefix, nextNum));
                  }}
                  error={errors.telefono}
                />

                <InputField
                  label="Dirección fiscal"
                  placeholder="Av. 20 entre calles 32 y 33, Barquisimeto, Lara"
                  value={form.direccionFiscal}
                  onChange={(e) => handleFieldChange('direccionFiscal', e.target.value)}
                  error={errors.direccionFiscal}
                  containerClassName="sm:col-span-2"
                />

                <InputField
                  label="Pie del ticket (opcional)"
                  placeholder="Gracias por su compra · Vuelva pronto"
                  value={form.pieTicket}
                  onChange={(e) => handleFieldChange('pieTicket', e.target.value)}
                  error={errors.pieTicket}
                  containerClassName="sm:col-span-2"
                />
              </div>
            </section>

            {/* Columna derecha: Vista previa en vivo */}
            <aside className="rounded-[var(--radius-xl)] border border-border-subtle bg-surface p-5 sm:p-6 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-bold text-ink-primary">Así se verá tu tienda</h2>
                <StatusBadge variant="mint">Vista previa en vivo</StatusBadge>
              </div>

              {/* Preview 1: Cabecera de Login y Caja */}
              <div className="space-y-2">
                <p className="text-[12px] font-medium text-ink-muted">Cabecera de Login y Caja</p>
                <div className="rounded-[var(--radius-lg)] bg-brand-primary p-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <StoreMark
                      name={previewName}
                      logoUrl={effectiveLogoUrl}
                      size="md"
                      tone="mint"
                    />
                    <div className="min-w-0">
                      <p className="text-[13px] font-bold text-brand-primary-fg truncate">
                        {previewName}
                      </p>
                      <p className="text-[11px] font-mono text-[var(--hero-muted)] truncate">
                        RIF {previewRif}
                      </p>
                    </div>
                  </div>
                  <span className="rounded-full bg-[var(--hero-surface-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--hero-subtext)] shrink-0">
                    Mostra
                  </span>
                </div>
              </div>

              {/* Preview 2: Encabezado de ticket (80 mm) */}
              <div className="space-y-2">
                <p className="text-[12px] font-medium text-ink-muted">
                  Encabezado de ticket (80 mm)
                </p>
                <div className="rounded-[var(--radius-lg)] border border-border-subtle bg-canvas px-5 py-6 font-mono text-[11px] text-ink-secondary space-y-4">
                  <div className="text-center space-y-1">
                    {effectiveLogoUrl && (
                      <div className="mx-auto mb-2 h-10 w-10 flex items-center justify-center">
                        <img
                          src={effectiveLogoUrl}
                          alt="Logo en ticket"
                          className="max-h-10 max-w-10 object-contain grayscale"
                        />
                      </div>
                    )}
                    <p className="text-[12px] font-bold text-ink-primary tracking-wide break-words">
                      {previewName.toUpperCase()}
                    </p>
                    <p className="tabular-nums">RIF: {previewRif}</p>
                    <p className="leading-relaxed break-words">{previewAddress}</p>
                    <p className="tabular-nums">Tel: {previewPhone}</p>
                  </div>

                  <div className="border-t border-dashed border-border-strong pt-3 space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] text-ink-muted tabular-nums">
                      <span>TICKET #00001</span>
                      <span>CAJA 01</span>
                    </div>
                    <div className="flex items-center justify-between text-ink-primary font-semibold tabular-nums">
                      <span>1x Harina P.A.N. 1kg</span>
                      <span>$1,35</span>
                    </div>
                  </div>

                  <div className="border-t border-dashed border-border-strong pt-3 text-center text-[11px] text-ink-muted break-words">
                    {previewFooter}
                  </div>
                </div>
              </div>
            </aside>
          </form>
        ) : currentStep === 2 ? (
          <SetupStep2BcvTaxes
            isAdmin={user?.rol_codigo === 'admin'}
            onNext={() => setCurrentStep(3)}
          />
        ) : currentStep === 3 ? (
          <SetupStep3AdminCash
            isAdmin={user?.rol_codigo === 'admin'}
            adminName={user?.nombre_completo ?? ''}
            onNext={() => setCurrentStep(4)}
          />
        ) : currentStep === 4 ? (
          <SetupStep4Printer
            isAdmin={user?.rol_codigo === 'admin'}
            onNext={() => setCurrentStep(5)}
          />
        ) : (
          <SetupStep5Products
            isAdmin={user?.rol_codigo === 'admin'}
            storeName={previewName}
            onFinish={() => {
              try {
                window.localStorage.setItem(SETUP_COMPLETED_KEY, 'true');
              } catch {
                // Ignorar limite
              }
              notify({
                variant: 'success',
                title: '¡Mostra listo para vender!',
                description: 'La configuración inicial quedó guardada.',
              });
              navigate(user?.rol_codigo === 'admin' ? '/elegir-modo' : '/login', {
                replace: true,
              });
            }}
          />
        )}
      </main>

      {/* Pie fijo inferior del asistente */}
      <footer className="sticky bottom-0 z-20 border-t border-border-subtle bg-surface px-4 sm:px-6 py-3.5">
        <div className="max-w-[1160px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <DmrAttribution
            prefix="Mostra v2.0"
            suffix="Podrás editar todo luego en Configuración"
          />

          {wizardLocked ? null : currentStep === 1 ? (
            <Button
              type="submit"
              form="setup-step-1-form"
              variant="primary"
              size="pos"
              loading={saving}
              rightIcon={<ArrowRightIcon size={16} />}
            >
              {saving ? 'Guardando…' : 'Siguiente: Tasa BCV e impuestos'}
            </Button>
          ) : currentStep < 5 ? (
            <div className="flex items-center gap-2.5">
              <Button
                variant="secondary"
                size="md"
                leftIcon={<ArrowLeftIcon size={16} />}
                onClick={() => setCurrentStep((prev) => Math.max(1, prev - 1))}
              >
                Anterior
              </Button>
              <Button
                type="submit"
                form={`setup-step-${currentStep}-form`}
                variant="primary"
                size="pos"
                rightIcon={<ArrowRightIcon size={16} />}
              >
                Siguiente
              </Button>
            </div>
          ) : (
            <Button
              variant="secondary"
              size="md"
              leftIcon={<ArrowLeftIcon size={16} />}
              onClick={() => setCurrentStep(4)}
            >
              Anterior
            </Button>
          )}
        </div>
      </footer>
    </div>
  );
}
