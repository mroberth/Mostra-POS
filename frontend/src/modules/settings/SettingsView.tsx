import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { ApiClientError, resolveMediaUrl } from '../../shared/api/client';
import {
  BrandAttribution,
  Button,
  ConfirmDialog,
  DataCard,
  EditIcon,
  FormModal,
  InputField,
  MonitorIcon,
  PlusIcon,
  RefreshIcon,
  ScreenHeader,
  SelectField,
  StateView,
  StatusBadge,
  TrashIcon,
  UploadIcon,
  useToast,
  type LanConnectionStatus,
} from '../../shared/components';
import { decCompare } from '../../shared/utils/decimal';
import { prepareSingleWebpFormData } from '../../shared/utils/imageWebp';
import {
  formatDateTimeVE,
  formatDecimalVE,
  formatPercentVE,
  parseFlexibleDecimalInput,
} from '../../shared/utils/localeVe';
import { authApi } from '../auth/authApi';
import type { PublicBranding, RoleItem, UserRecord } from '../auth/types';
import { settingsApi } from './settingsApi';
import { HelpTip } from '../../shared/help';
import { BrandProfilesPanel } from './BrandProfilesPanel';
import { ReceiptBuilderPanel } from './ReceiptBuilderPanel';
import { ShelfLabelsPanel } from './ShelfLabelsPanel';
import type { BackupStatus, SettingsResponse, TaxItem, TerminalItem } from './types';

type SettingsTab =
  | 'comercio'
  | 'identidad'
  | 'comprobantes'
  | 'habladores'
  | 'impuestos'
  | 'terminales'
  | 'usuarios'
  | 'acerca';

const EDITABLE_KEYS = [
  'comercio.nombre',
  'comercio.rif',
  'comercio.direccion',
  'comercio.telefono',
  'fiscal.igtf_habilitado',
  'fiscal.tasa_igtf',
  'caja.cierre_ciego',
  'caja.redondeo_efectivo_ves',
  'tasas.alerta_horas_vencimiento',
  'impresion.pie_ticket',
  'impresion.columnas_ticket',
] as const;

const PRINTER_MODE_LABELS: Record<TerminalItem['modo_impresora'], string> = {
  ninguno: 'Sin tickera (navegador)',
  agente_escpos: 'Tickera térmica 80 mm (agente local)',
  agente_fiscal: 'Impresora fiscal (agente local)',
};

const CONNECTION_LABELS: Record<
  LanConnectionStatus,
  { label: string; variant: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  online: { label: 'Conectado', variant: 'success' },
  degraded: { label: 'Degradado', variant: 'warning' },
  offline: { label: 'Sin conexión', variant: 'danger' },
  checking: { label: 'Verificando', variant: 'neutral' },
};

function useIsDesktopSm(): boolean {
  const [matches, setMatches] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 640px)').matches : true,
  );

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 640px)');
    const onChange = (event: MediaQueryListEvent) => setMatches(event.matches);
    setMatches(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return matches;
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof ApiClientError && err.code === 'REQUEST_ABORTED')
  );
}

function extractFieldErrors(err: unknown): Record<string, string> {
  if (!(err instanceof ApiClientError) || !err.details || typeof err.details !== 'object') {
    return {};
  }
  const map: Record<string, string> = {};
  for (const [k, v] of Object.entries(err.details)) {
    if (typeof v === 'string' && v.trim() !== '') {
      map[k] = v;
    }
  }
  return map;
}

function normalizeRifPreview(raw: string): string {
  const upper = raw.trim().toUpperCase();
  if (upper === '') return '';
  const hyphen = /^([VEJGP])-(\d{6,10})-(\d)$/.exec(upper);
  if (hyphen) return `${hyphen[1]}-${hyphen[2]}-${hyphen[3]}`;
  const compact = /^([VEJGP])-?(\d{8})(\d)$/.exec(upper);
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`;
  const plain = /^([VEJGP])-?(\d{6,10})$/.exec(upper);
  if (plain) return `${plain[1]}-${plain[2]}`;
  return upper;
}

export interface SettingsViewProps {
  canManageSettings: boolean;
  canManageUsers: boolean;
  currentUserId?: number;
  lanStatus?: LanConnectionStatus;
  latencyMs?: number | null;
  statusDetail?: string;
  onRefreshHealth?: () => void;
  onBrandingUpdated: (branding: PublicBranding) => void;
}

export function SettingsView({
  canManageSettings,
  canManageUsers,
  currentUserId,
  lanStatus = 'online',
  latencyMs = null,
  statusDetail,
  onRefreshHealth,
  onBrandingUpdated,
}: SettingsViewProps) {
  const { showToast } = useToast();
  const isDesktop = useIsDesktopSm();

  const [activeTab, setActiveTab] = useState<SettingsTab>('comercio');
  const [pendingTab, setPendingTab] = useState<SettingsTab | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<SettingsResponse | null>(null);

  // Formulario de configuraciones
  const [savedValues, setSavedValues] = useState<Record<string, string | boolean>>({});
  const [formValues, setFormValues] = useState<Record<string, string | boolean>>({});
  const [settingsErrors, setSettingsErrors] = useState<Record<string, string>>({});
  const [savingSettings, setSavingSettings] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [confirmRemoveLogo, setConfirmRemoveLogo] = useState(false);
  const [removingLogo, setRemovingLogo] = useState(false);
  const [backupStatus, setBackupStatus] = useState<BackupStatus | null>(null);
  const [runningBackup, setRunningBackup] = useState(false);

  const loadBackupStatus = useCallback(async () => {
    if (!canManageSettings) return;
    try {
      const res = await settingsApi.getBackupStatus();
      setBackupStatus(res.data);
    } catch {
      // Silencioso; la vista principal sigue operativa
    }
  }, [canManageSettings]);

  useEffect(() => {
    if (activeTab === 'acerca') {
      void loadBackupStatus();
    }
  }, [activeTab, loadBackupStatus]);

  const handleRunBackupNow = async () => {
    setRunningBackup(true);
    try {
      const res = await settingsApi.runBackupNow();
      setBackupStatus(res.data);
      showToast('Respaldo local creado correctamente', 'success');
    } catch (err) {
      showToast(
        err instanceof ApiClientError ? err.message : 'No se pudo generar el respaldo.',
        'error',
      );
    } finally {
      setRunningBackup(false);
    }
  };

  const formatBytes = (bytes: number | null): string => {
    if (bytes === null || bytes <= 0) return '0 KB';
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  // Impuestos modal y confirmación
  const [taxModalOpen, setTaxModalOpen] = useState(false);
  const [editingTax, setEditingTax] = useState<TaxItem | null>(null);
  const [taxCode, setTaxCode] = useState('');
  const [taxName, setTaxName] = useState('');
  const [taxRate, setTaxRate] = useState('16,0000');
  const [taxFiscalCode, setTaxFiscalCode] = useState('');
  const [taxDefault, setTaxDefault] = useState(false);
  const [taxActive, setTaxActive] = useState(true);
  const [savingTax, setSavingTax] = useState(false);
  const [taxModalError, setTaxModalError] = useState<string | null>(null);
  const [taxFieldErrors, setTaxFieldErrors] = useState<Record<string, string>>({});
  const [confirmTaxRateChange, setConfirmTaxRateChange] = useState<string | null>(null);

  // Usuarios
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [usersLoaded, setUsersLoaded] = useState(false);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserRecord | null>(null);
  const [userUsername, setUserUsername] = useState('');
  const [userFullName, setUserFullName] = useState('');
  const [userPassword, setUserPassword] = useState('');
  const [userPasswordConfirm, setUserPasswordConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [userRoleId, setUserRoleId] = useState('');
  const [userActive, setUserActive] = useState(true);
  const [savingUser, setSavingUser] = useState(false);
  const [userModalError, setUserModalError] = useState<string | null>(null);
  const [userFieldErrors, setUserFieldErrors] = useState<Record<string, string>>({});
  const [confirmUserChangeMsg, setConfirmUserChangeMsg] = useState<string | null>(null);

  const liveTaxErrors = useMemo(() => {
    const errs: Record<string, string> = {};
    const code = taxCode.trim().toUpperCase();
    const existingTaxes = data?.impuestos ?? [];
    if (!editingTax && code !== '') {
      if (!/^[A-Z0-9_-]{2,30}$/.test(code)) {
        errs.codigo = 'Usa letras, números, guion o guion bajo (2 a 30 caracteres).';
      } else if (existingTaxes.some((t) => t.codigo.toUpperCase() === code)) {
        errs.codigo = `Ya existe un impuesto con código "${code}".`;
      }
    }
    const rateRaw = taxRate.trim().replace(',', '.');
    if (rateRaw !== '') {
      const n = Number(rateRaw);
      if (!/^\d+(\.\d{1,4})?$/.test(rateRaw) || n < 0 || n > 100) {
        errs.tasa = 'Ingresa una alícuota entre 0 y 100 (máx. 4 decimales).';
      }
    }
    if (taxName.trim().length > 80) {
      errs.nombre = 'Máximo 80 caracteres.';
    }
    return errs;
  }, [editingTax, taxCode, taxRate, taxName, data?.impuestos]);

  const liveUserErrors = useMemo(() => {
    const errs: Record<string, string> = {};
    const username = userUsername.trim().toLowerCase();
    if (!editingUser && username !== '') {
      if (!/^[a-z0-9._-]{3,60}$/.test(username)) {
        errs.nombre_usuario = 'Usa entre 3 y 60 caracteres en minúsculas (sin espacios).';
      } else if (username === 'soporte') {
        errs.nombre_usuario = 'El usuario "soporte" está reservado y se gestiona solo por CLI.';
      } else if (users.some((u) => u.nombre_usuario.toLowerCase() === username)) {
        errs.nombre_usuario = `El usuario "${username}" ya existe.`;
      }
    }
    if (userPassword !== '' && userPassword.length < 8) {
      errs.clave = 'La contraseña debe tener al menos 8 caracteres.';
    }
    if (userPasswordConfirm !== '' && userPasswordConfirm !== userPassword) {
      errs.clave_confirm = 'Las contraseñas no coinciden.';
    }
    return errs;
  }, [editingUser, userUsername, userPassword, userPasswordConfirm, users]);

  const settingsAbortRef = useRef<AbortController | null>(null);
  const usersAbortRef = useRef<AbortController | null>(null);

  const mapServerValues = (valores: Record<string, unknown>) => {
    const mapped: Record<string, string | boolean> = {};
    for (const [k, v] of Object.entries(valores)) {
      if (typeof v === 'boolean') {
        mapped[k] = v;
      } else if (k === 'fiscal.tasa_igtf' && v !== null && v !== undefined) {
        mapped[k] = formatDecimalVE(String(v), 2);
      } else if (v !== null && v !== undefined && typeof v !== 'object') {
        mapped[k] = String(v);
      } else {
        mapped[k] = '';
      }
    }
    return mapped;
  };

  const loadSettings = useCallback(async (silent = false) => {
    settingsAbortRef.current?.abort();
    const controller = new AbortController();
    settingsAbortRef.current = controller;

    if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const response = await settingsApi.getAll(controller.signal);
      if (controller.signal.aborted || settingsAbortRef.current !== controller) return;
      setData(response.data);
      const mapped = mapServerValues(response.data.valores);
      setSavedValues(mapped);
      if (!silent) {
        setFormValues(mapped);
      }
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted || settingsAbortRef.current !== controller) {
        return;
      }
      if (!silent) {
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'No fue posible cargar la configuración del comercio.',
        );
      } else {
        showToast(
          err instanceof ApiClientError
            ? err.message
            : 'No se pudo refrescar la configuración.',
          'error',
        );
      }
    } finally {
      if (settingsAbortRef.current === controller) {
        settingsAbortRef.current = null;
        if (!silent) {
          setLoading(false);
        }
      }
    }
  }, [showToast]);

  const loadUsers = useCallback(async () => {
    if (!canManageUsers) return;
    usersAbortRef.current?.abort();
    const controller = new AbortController();
    usersAbortRef.current = controller;

    setLoadingUsers(true);
    setUsersError(null);
    try {
      const [usersRes, rolesRes] = await Promise.all([
        authApi.listUsers(controller.signal),
        authApi.listRoles(controller.signal),
      ]);
      if (controller.signal.aborted || usersAbortRef.current !== controller) return;
      setUsers(usersRes.data);
      setRoles(rolesRes.data);
      setUsersLoaded(true);
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted || usersAbortRef.current !== controller) {
        return;
      }
      setUsersError(
        err instanceof ApiClientError ? err.message : 'No fue posible cargar los usuarios.',
      );
    } finally {
      if (usersAbortRef.current === controller) {
        usersAbortRef.current = null;
        setLoadingUsers(false);
      }
    }
  }, [canManageUsers]);

  useEffect(() => {
    void loadSettings(false);
    return () => {
      settingsAbortRef.current?.abort();
      usersAbortRef.current?.abort();
    };
  }, [loadSettings]);

  useEffect(() => {
    if (activeTab === 'usuarios' && canManageUsers && !usersLoaded && !loadingUsers && !usersError) {
      void loadUsers();
    }
  }, [activeTab, canManageUsers, usersLoaded, loadingUsers, usersError, loadUsers]);

  const changedPayload = useMemo(() => {
    const diff: Record<string, string | boolean | null> = {};
    for (const key of EDITABLE_KEYS) {
      const current = formValues[key];
      const saved = savedValues[key];
      if (typeof saved === 'boolean' || key === 'fiscal.igtf_habilitado' || key === 'caja.cierre_ciego') {
        if (Boolean(current) !== Boolean(saved)) {
          diff[key] = Boolean(current);
        }
      } else if (String(current ?? '').trim() !== String(saved ?? '').trim()) {
        diff[key] = String(current ?? '');
      }
    }
    return diff;
  }, [formValues, savedValues]);

  const isDirty = Object.keys(changedPayload).length > 0;

  const requestTabChange = (nextId: string) => {
    const next = nextId as SettingsTab;
    if (next === activeTab) return;
    if (activeTab === 'comercio' && isDirty) {
      setPendingTab(next);
      return;
    }
    setActiveTab(next);
  };

  const handleDiscardChanges = () => {
    setFormValues(savedValues);
    setSettingsErrors({});
  };

  const handleSaveSettings = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const errs: Record<string, string> = {};

    const nombre = String(formValues['comercio.nombre'] ?? '').trim();
    if (nombre === '') {
      errs['comercio.nombre'] = 'El nombre comercial es obligatorio.';
    } else if (nombre.length > 120) {
      errs['comercio.nombre'] = 'Máximo 120 caracteres.';
    }

    const rif = String(formValues['comercio.rif'] ?? '').trim();
    if (rif !== '' && !/^[VEJGPvejgp]-?\d{6,10}(-?\d)?$/.test(rif)) {
      errs['comercio.rif'] = 'Formato inválido. Ejemplo: J-12345678-9.';
    }

    const igtfRaw = String(formValues['fiscal.tasa_igtf'] ?? '').trim();
    const igtfNormalized = parseFlexibleDecimalInput(igtfRaw, 2);
    if (igtfNormalized === null) {
      errs['fiscal.tasa_igtf'] = 'Usa un número válido con hasta 2 decimales (ej. 3,00).';
    } else if (decCompare(igtfNormalized, '0', 2) < 0 || decCompare(igtfNormalized, '100', 2) > 0) {
      errs['fiscal.tasa_igtf'] = 'Debe estar entre 0,00 y 100,00.';
    }

    const colsRaw = String(formValues['impresion.columnas_ticket'] ?? '').trim();
    if (!/^\d+$/.test(colsRaw)) {
      errs['impresion.columnas_ticket'] = 'Ingresa un número entero entre 32 y 80.';
    } else {
      const colsNum = parseInt(colsRaw, 10);
      if (colsNum < 32 || colsNum > 80) {
        errs['impresion.columnas_ticket'] = 'Debe estar entre 32 y 80 columnas.';
      }
    }

    const phone = String(formValues['comercio.telefono'] ?? '');
    if (phone.trim().length > 40) {
      errs['comercio.telefono'] = 'Máximo 40 caracteres.';
    }

    const address = String(formValues['comercio.direccion'] ?? '');
    if (address.trim().length > 255) {
      errs['comercio.direccion'] = 'Máximo 255 caracteres.';
    }

    const footer = String(formValues['impresion.pie_ticket'] ?? '');
    if (footer.trim().length > 500) {
      errs['impresion.pie_ticket'] = 'Máximo 500 caracteres.';
    }

    setSettingsErrors(errs);
    if (Object.keys(errs).length > 0) {
      showToast('Revisa los campos señalados antes de guardar.', 'warning');
      return;
    }

    if (!isDirty) {
      showToast('No hay cambios pendientes por guardar.', 'info');
      return;
    }

    const payloadToSend: Record<string, string | boolean | null> = { ...changedPayload };
    if ('comercio.rif' in payloadToSend && typeof payloadToSend['comercio.rif'] === 'string') {
      payloadToSend['comercio.rif'] = normalizeRifPreview(payloadToSend['comercio.rif']);
    }
    if ('fiscal.tasa_igtf' in payloadToSend && igtfNormalized !== null) {
      payloadToSend['fiscal.tasa_igtf'] = igtfNormalized;
    }

    setSavingSettings(true);
    try {
      const res = await settingsApi.updateValues(payloadToSend);
      setData(res.data);
      const synced = mapServerValues(res.data.valores);
      setSavedValues(synced);
      setFormValues(synced);
      setSettingsErrors({});
      onBrandingUpdated({
        nombre: String(res.data.valores['comercio.nombre'] ?? 'Mostra'),
        rif: String(res.data.valores['comercio.rif'] ?? ''),
        ruta_logo: (res.data.valores['comercio.ruta_logo'] as string | null) ?? null,
      });
      showToast('Configuración guardada', 'success');
    } catch (err) {
      const fields = extractFieldErrors(err);
      if (Object.keys(fields).length > 0) {
        setSettingsErrors(fields);
      }
      showToast(
        err instanceof ApiClientError
          ? err.message
          : 'No fue posible guardar la configuración.',
        'error',
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const handleLogoUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setUploadingLogo(true);
    try {
      const formData = await prepareSingleWebpFormData(file, 'logo', 320);
      const res = await settingsApi.uploadLogo(formData);
      const nextLogo = res.data.ruta_logo;

      setData((prev) =>
        prev
          ? {
              ...prev,
              valores: { ...prev.valores, 'comercio.ruta_logo': nextLogo },
            }
          : prev,
      );
      setSavedValues((prev) => ({ ...prev, 'comercio.ruta_logo': nextLogo }));
      setFormValues((prev) => ({ ...prev, 'comercio.ruta_logo': nextLogo }));
      onBrandingUpdated({
        nombre: String(savedValues['comercio.nombre'] ?? data?.valores['comercio.nombre'] ?? 'Mostra'),
        rif: String(savedValues['comercio.rif'] ?? data?.valores['comercio.rif'] ?? ''),
        ruta_logo: nextLogo,
      });
      showToast('Logotipo actualizado', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No fue posible subir el logotipo.',
        'error',
      );
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleRemoveLogo = async () => {
    setRemovingLogo(true);
    try {
      const res = await settingsApi.updateValues({ 'comercio.ruta_logo': null });
      setData(res.data);
      setSavedValues((prev) => ({ ...prev, 'comercio.ruta_logo': '' }));
      setFormValues((prev) => ({ ...prev, 'comercio.ruta_logo': '' }));
      setConfirmRemoveLogo(false);
      onBrandingUpdated({
        nombre: String(res.data.valores['comercio.nombre'] ?? 'Mostra'),
        rif: String(res.data.valores['comercio.rif'] ?? ''),
        ruta_logo: null,
      });
      showToast('Logotipo eliminado', 'success');
    } catch (err) {
      showToast(
        err instanceof ApiClientError ? err.message : 'No fue posible quitar el logotipo.',
        'error',
      );
    } finally {
      setRemovingLogo(false);
    }
  };

  const openCreateTax = () => {
    setEditingTax(null);
    setTaxCode('');
    setTaxName('');
    setTaxRate('16,0000');
    setTaxFiscalCode('');
    setTaxDefault(false);
    setTaxActive(true);
    setTaxModalError(null);
    setTaxFieldErrors({});
    setTaxModalOpen(true);
  };

  const openEditTax = (tax: TaxItem) => {
    setEditingTax(tax);
    setTaxCode(tax.codigo);
    setTaxName(tax.nombre);
    setTaxRate(formatDecimalVE(tax.tasa, 4));
    setTaxFiscalCode(tax.codigo_fiscal ?? '');
    setTaxDefault(tax.por_defecto);
    setTaxActive(tax.activo);
    setTaxModalError(null);
    setTaxFieldErrors({});
    setTaxModalOpen(true);
  };

  const validateTaxForm = (): { normalizedRate: string | null; valid: boolean } => {
    const errs: Record<string, string> = {};
    if (!editingTax) {
      const code = taxCode.trim().toUpperCase();
      if (!/^[A-Z0-9_-]{2,30}$/.test(code)) {
        errs.codigo = 'Usa de 2 a 30 caracteres (mayúsculas, números o guion bajo).';
      }
    }
    if (taxName.trim() === '' || taxName.trim().length > 80) {
      errs.nombre = 'El nombre es obligatorio (máximo 80 caracteres).';
    }
    const normalizedRate = parseFlexibleDecimalInput(taxRate, 4);
    if (normalizedRate === null) {
      errs.tasa = 'Ingresa una alícuota válida (ej. 16,0000).';
    } else if (
      decCompare(normalizedRate, '0', 4) < 0 ||
      decCompare(normalizedRate, '100', 4) > 0
    ) {
      errs.tasa = 'La tasa debe estar entre 0,0000 y 100,0000.';
    }
    if (taxFiscalCode.trim().length > 10) {
      errs.codigo_fiscal = 'Máximo 10 caracteres.';
    }
    if (taxDefault && !taxActive) {
      errs.por_defecto = 'No puedes marcar como predeterminado un impuesto inactivo.';
    }

    setTaxFieldErrors(errs);
    return { normalizedRate, valid: Object.keys(errs).length === 0 };
  };

  const executeSaveTax = async (normalizedRate: string) => {
    setSavingTax(true);
    setTaxModalError(null);
    try {
      if (editingTax) {
        await settingsApi.updateTax(editingTax.id, {
          nombre: taxName.trim(),
          tasa: normalizedRate,
          codigo_fiscal: taxFiscalCode.trim() || null,
          por_defecto: taxDefault,
          activo: taxActive,
        });
        showToast('Impuesto actualizado', 'success');
      } else {
        await settingsApi.createTax({
          codigo: taxCode.trim().toUpperCase(),
          nombre: taxName.trim(),
          tasa: normalizedRate,
          codigo_fiscal: taxFiscalCode.trim() || null,
          por_defecto: taxDefault,
          activo: taxActive,
        });
        showToast('Impuesto registrado', 'success');
      }
      setConfirmTaxRateChange(null);
      setTaxModalOpen(false);
      await loadSettings(true);
    } catch (err) {
      const fields = extractFieldErrors(err);
      if (Object.keys(fields).length > 0) {
        setTaxFieldErrors(fields);
      }
      setTaxModalError(
        err instanceof ApiClientError
          ? err.message
          : 'No fue posible guardar el impuesto. Verifica los datos e intenta de nuevo.',
      );
    } finally {
      setSavingTax(false);
    }
  };

  const handleSaveTax = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { normalizedRate, valid } = validateTaxForm();
    if (!valid || normalizedRate === null) {
      return;
    }

    if (editingTax && decCompare(normalizedRate, editingTax.tasa, 4) !== 0) {
      setConfirmTaxRateChange(normalizedRate);
      return;
    }

    await executeSaveTax(normalizedRate);
  };

  const openCreateUser = () => {
    const defaultRole =
      roles.find((r) => r.codigo === 'cajero') ?? roles[0];
    setEditingUser(null);
    setUserUsername('');
    setUserFullName('');
    setUserPassword('');
    setUserPasswordConfirm('');
    setShowPassword(false);
    setUserRoleId(defaultRole ? String(defaultRole.id) : '');
    setUserActive(true);
    setUserModalError(null);
    setUserFieldErrors({});
    setUserModalOpen(true);
  };

  const openEditUser = (user: UserRecord) => {
    setEditingUser(user);
    setUserUsername(user.nombre_usuario);
    setUserFullName(user.nombre_completo);
    setUserPassword('');
    setUserPasswordConfirm('');
    setShowPassword(false);
    setUserRoleId(String(user.rol_id));
    setUserActive(user.activo);
    setUserModalError(null);
    setUserFieldErrors({});
    setUserModalOpen(true);
  };

  const executeSaveUser = async () => {
    const parsedRoleId = parseInt(userRoleId, 10);
    setSavingUser(true);
    setUserModalError(null);
    try {
      if (editingUser) {
        await authApi.updateUser(editingUser.id, {
          nombre_completo: userFullName.trim(),
          rol_id: parsedRoleId,
          activo: userActive,
          ...(userPassword ? { clave: userPassword } : {}),
        });
        showToast('Usuario actualizado', 'success');
      } else {
        await authApi.createUser({
          nombre_usuario: userUsername.trim().toLowerCase(),
          nombre_completo: userFullName.trim(),
          clave: userPassword,
          rol_id: parsedRoleId,
          activo: userActive,
        });
        showToast('Usuario creado', 'success');
      }
      setConfirmUserChangeMsg(null);
      setUserModalOpen(false);
      await loadUsers();
    } catch (err) {
      const fields = extractFieldErrors(err);
      if (Object.keys(fields).length > 0) {
        setUserFieldErrors(fields);
      }
      setUserModalError(
        err instanceof ApiClientError
          ? err.message
          : 'No fue posible guardar el usuario. Revisa los datos e intenta de nuevo.',
      );
    } finally {
      setSavingUser(false);
    }
  };

  const handleSaveUser = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const errs: Record<string, string> = {};

    if (!editingUser) {
      const uname = userUsername.trim().toLowerCase();
      if (!/^[a-z0-9._-]{3,60}$/.test(uname)) {
        errs.nombre_usuario = 'Usa entre 3 y 60 caracteres en minúsculas (letras, números, punto o guion).';
      }
    }
    if (userFullName.trim() === '' || userFullName.trim().length > 120) {
      errs.nombre_completo = 'El nombre completo es obligatorio (máximo 120 caracteres).';
    }
    if (!userRoleId || !/^\d+$/.test(userRoleId)) {
      errs.rol_id = 'Selecciona un rol válido.';
    }
    if (!editingUser && userPassword.length < 8) {
      errs.clave = 'La contraseña debe tener al menos 8 caracteres.';
    } else if (editingUser && userPassword !== '' && userPassword.length < 8) {
      errs.clave = 'La nueva contraseña debe tener al menos 8 caracteres.';
    } else if (userPassword.length > 128) {
      errs.clave = 'La contraseña no puede exceder 128 caracteres.';
    }
    if ((userPassword !== '' || !editingUser) && userPassword !== userPasswordConfirm) {
      errs.clave_confirm = 'Las contraseñas no coinciden.';
    }

    setUserFieldErrors(errs);
    if (Object.keys(errs).length > 0) {
      return;
    }

    if (editingUser) {
      const parsedRoleId = parseInt(userRoleId, 10);
      const roleChanged = parsedRoleId !== editingUser.rol_id;
      const deactivated = editingUser.activo && !userActive;
      if (roleChanged || deactivated) {
        const nextRole = roles.find((r) => r.id === parsedRoleId)?.nombre ?? 'seleccionado';
        const reasons: string[] = [];
        if (roleChanged) {
          reasons.push(`su rol cambiará de "${editingUser.rol_nombre}" a "${nextRole}"`);
        }
        if (deactivated) {
          reasons.push('su cuenta quedará desactivada y no podrá iniciar sesión');
        }
        setConfirmUserChangeMsg(
          `Vas a actualizar a ${editingUser.nombre_completo}: ${reasons.join(' y ')}. ¿Deseas continuar?`,
        );
        return;
      }
    }

    await executeSaveUser();
  };

  const warehouseNameById = useMemo(() => {
    const map = new Map<number, string>();
    for (const wh of data?.almacenes ?? []) {
      map.set(wh.id, wh.nombre);
    }
    return map;
  }, [data?.almacenes]);

  const subTabs = [
    { id: 'comercio', label: 'Comercio y operación' },
    { id: 'identidad', label: 'Perfil e identidad' },
    { id: 'comprobantes', label: 'Comprobantes' },
    { id: 'habladores', label: 'Habladores' },
    { id: 'impuestos', label: 'Impuestos' },
    ...(canManageSettings ? [{ id: 'terminales', label: 'Terminales' }] : []),
    ...(canManageUsers ? [{ id: 'usuarios', label: 'Usuarios y roles' }] : []),
    { id: 'acerca', label: 'Acerca de' },
  ];

  const logoUrl = resolveMediaUrl(String(formValues['comercio.ruta_logo'] ?? '') || null);
  const igtfEnabled = Boolean(formValues['fiscal.igtf_habilitado']);
  const connBadge = CONNECTION_LABELS[lanStatus];
  const isEditingSelf = Boolean(editingUser && currentUserId && editingUser.id === currentUserId);

  const previewMerchant = String(formValues['comercio.nombre'] ?? '').trim() || 'Nombre del comercio';
  const previewRif = normalizeRifPreview(String(formValues['comercio.rif'] ?? ''));
  const previewPhone = String(formValues['comercio.telefono'] ?? '').trim();
  const previewFooter =
    String(formValues['impresion.pie_ticket'] ?? '').trim() || '¡Gracias por su compra!';
  const previewCols = /^\d+$/.test(String(formValues['impresion.columnas_ticket'] ?? ''))
    ? String(formValues['impresion.columnas_ticket'])
    : '42';

  return (
    <div className="flex flex-col gap-5">
      <div data-tour="settings-header">
        <ScreenHeader
          title="Configuración"
          subtitle="Identidad del comercio, impuestos, cajas conectadas y control de acceso."
        subTabs={subTabs}
        activeSubTab={activeTab}
        onSelectSubTab={requestTabChange}
      />
      </div>

      {loading && (
        <StateView kind="loading" title="Cargando configuración" skeletonLines={3} />
      )}

      {!loading && error && (
        <StateView
          kind="error"
          title="No se pudo cargar la configuración"
          description={error}
          actionLabel="Reintentar"
          onAction={() => void loadSettings(false)}
        />
      )}

      {!loading && !error && data && activeTab === 'comercio' && (
        <section className="rounded-lg border border-line-subtle bg-surface p-5 sm:p-6">
          {!canManageSettings && (
            <div
              role="status"
              className="mb-5 rounded-md border border-line-subtle bg-subtle px-4 py-3 text-[13px] text-ink-secondary"
            >
              Estás viendo la configuración en modo solo lectura. Solo un administrador puede modificar estos datos.
            </div>
          )}

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
            <form
              onSubmit={(e) => void handleSaveSettings(e)}
              className="max-w-2xl space-y-6"
              noValidate
            >
              <div className="space-y-4">
                <div className="border-b border-line-subtle pb-2">
                  <h2 className="text-[16px] font-bold text-ink-primary">
                    Identidad del comercio
                  </h2>
                  <p className="text-[13px] text-ink-secondary">
                    Datos mostrados en la barra superior y en los comprobantes de venta.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex h-16 w-28 items-center justify-center overflow-hidden rounded-lg border border-line-subtle bg-canvas p-2">
                    {logoUrl ? (
                      <img
                        src={logoUrl}
                        alt="Logotipo del comercio"
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <span className="text-[12px] font-medium text-ink-secondary">Sin logo</span>
                    )}
                  </div>

                  {canManageSettings && (
                    <>
                      <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border border-line-strong bg-surface px-4 text-[13px] font-semibold text-ink-primary transition-colors hover:bg-subtle focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-line-focus">
                        <UploadIcon size={16} />
                        <span>{uploadingLogo ? 'Optimizando imagen…' : 'Subir logotipo'}</span>
                        <input
                          type="file"
                          accept="image/webp,image/png,image/jpeg"
                          onChange={(e) => void handleLogoUpload(e)}
                          disabled={uploadingLogo}
                          className="sr-only"
                        />
                      </label>

                      {logoUrl && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="md"
                          className="min-h-[44px] text-status-danger hover:bg-status-danger-bg"
                          leftIcon={<TrashIcon size={16} />}
                          onClick={() => setConfirmRemoveLogo(true)}
                          disabled={uploadingLogo || removingLogo}
                        >
                          Quitar logotipo
                        </Button>
                      )}
                    </>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <InputField
                    label="Nombre comercial"
                    maxLength={120}
                    value={String(formValues['comercio.nombre'] ?? '')}
                    onChange={(e) => {
                      setFormValues((prev) => ({ ...prev, 'comercio.nombre': e.target.value }));
                      if (settingsErrors['comercio.nombre']) {
                        setSettingsErrors((prev) => ({ ...prev, 'comercio.nombre': '' }));
                      }
                    }}
                    error={settingsErrors['comercio.nombre'] || null}
                    disabled={!canManageSettings}
                  />

                  <InputField
                    label="RIF fiscal"
                    maxLength={20}
                    value={String(formValues['comercio.rif'] ?? '')}
                    onChange={(e) => {
                      setFormValues((prev) => ({ ...prev, 'comercio.rif': e.target.value }));
                      if (settingsErrors['comercio.rif']) {
                        setSettingsErrors((prev) => ({ ...prev, 'comercio.rif': '' }));
                      }
                    }}
                    error={settingsErrors['comercio.rif'] || null}
                    hint="Ejemplo: J-12345678-9"
                    disabled={!canManageSettings}
                  />

                  <InputField
                    label="Teléfono"
                    type="tel"
                    inputMode="tel"
                    maxLength={40}
                    value={String(formValues['comercio.telefono'] ?? '')}
                    onChange={(e) => {
                      setFormValues((prev) => ({ ...prev, 'comercio.telefono': e.target.value }));
                      if (settingsErrors['comercio.telefono']) {
                        setSettingsErrors((prev) => ({ ...prev, 'comercio.telefono': '' }));
                      }
                    }}
                    error={settingsErrors['comercio.telefono'] || null}
                    disabled={!canManageSettings}
                  />

                  <InputField
                    label="Dirección fiscal"
                    maxLength={255}
                    value={String(formValues['comercio.direccion'] ?? '')}
                    onChange={(e) => {
                      setFormValues((prev) => ({ ...prev, 'comercio.direccion': e.target.value }));
                      if (settingsErrors['comercio.direccion']) {
                        setSettingsErrors((prev) => ({ ...prev, 'comercio.direccion': '' }));
                      }
                    }}
                    error={settingsErrors['comercio.direccion'] || null}
                    disabled={!canManageSettings}
                  />
                </div>
              </div>

              <div className="space-y-4 border-t border-line-subtle pt-5">
                <div>
                  <h2 className="inline-flex items-center gap-1 text-[16px] font-bold text-ink-primary">
                    <span>IGTF e impresión de ticket</span>
                    <HelpTip termId="igtf" />
                  </h2>
                  <p className="text-[13px] text-ink-secondary">
                    Cobro automático de IGTF en divisas y formato del comprobante POS-80C.
                  </p>
                </div>

                <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-md border border-line-subtle bg-canvas px-3 py-2 text-[14px] text-ink-primary">
                  <input
                    type="checkbox"
                    checked={igtfEnabled}
                    onChange={(e) =>
                      setFormValues((prev) => ({
                        ...prev,
                        'fiscal.igtf_habilitado': e.target.checked,
                      }))
                    }
                    disabled={!canManageSettings}
                    className="h-4 w-4 rounded-xs border border-line-strong"
                  />
                  <span>Cobrar IGTF automáticamente sobre la porción pagada en divisas</span>
                </label>

                <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-md border border-line-subtle bg-canvas px-3 py-2 text-[14px] text-ink-primary">
                  <input
                    type="checkbox"
                    checked={Boolean(formValues['caja.cierre_ciego'])}
                    onChange={(e) =>
                      setFormValues((prev) => ({
                        ...prev,
                        'caja.cierre_ciego': e.target.checked,
                      }))
                    }
                    disabled={!canManageSettings}
                    className="h-4 w-4 rounded-xs border border-line-strong"
                  />
                  <span className="inline-flex items-center gap-1.5">
                    <span>Cierre ciego de caja (ocultar saldos esperados al cajero)</span>
                    <HelpTip
                      title="Cierre ciego de caja"
                      description="Al activarlo, el cajero ingresa cuánto efectivo contó físicamente en Bs y USD sin ver el saldo esperado ni la diferencia. Solo supervisores y administradores verán si sobró o faltó dinero."
                    />
                  </span>
                </label>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <SelectField
                    label="Redondeo en vueltos efectivo Bs"
                    value={String(formValues['caja.redondeo_efectivo_ves'] ?? '0')}
                    onChange={(e) =>
                      setFormValues((prev) => ({
                        ...prev,
                        'caja.redondeo_efectivo_ves': e.target.value,
                      }))
                    }
                    disabled={!canManageSettings}
                    hint="Sugerencia práctica en caja cuando no hay billetes pequeños."
                    options={[
                      { value: '0', label: 'Desactivado (exacto)' },
                      { value: '1', label: 'Múltiplos de 1 Bs' },
                      { value: '5', label: 'Múltiplos de 5 Bs' },
                      { value: '10', label: 'Múltiplos de 10 Bs' },
                    ]}
                  />
                  <InputField
                    label="Alerta tasa BCV vencida (horas)"
                    inputMode="numeric"
                    tabular
                    maxLength={3}
                    value={String(formValues['tasas.alerta_horas_vencimiento'] ?? '24')}
                    onChange={(e) => {
                      setFormValues((prev) => ({
                        ...prev,
                        'tasas.alerta_horas_vencimiento': e.target.value,
                      }));
                      if (settingsErrors['tasas.alerta_horas_vencimiento']) {
                        setSettingsErrors((prev) => ({
                          ...prev,
                          'tasas.alerta_horas_vencimiento': '',
                        }));
                      }
                    }}
                    error={settingsErrors['tasas.alerta_horas_vencimiento'] || null}
                    hint="Sugerido: 24 h (el BCV publica a las 4:00 p. m.)"
                    disabled={!canManageSettings}
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className={igtfEnabled ? '' : 'opacity-60'}>
                    <InputField
                      label="Tasa IGTF (%)"
                      inputMode="decimal"
                      tabular
                      maxLength={8}
                      value={String(formValues['fiscal.tasa_igtf'] ?? '3,00')}
                      onChange={(e) => {
                        setFormValues((prev) => ({ ...prev, 'fiscal.tasa_igtf': e.target.value }));
                        if (settingsErrors['fiscal.tasa_igtf']) {
                          setSettingsErrors((prev) => ({ ...prev, 'fiscal.tasa_igtf': '' }));
                        }
                      }}
                      error={settingsErrors['fiscal.tasa_igtf'] || null}
                      hint={
                        igtfEnabled
                          ? 'Sugerido en Venezuela: 3,00%'
                          : 'Activa el cobro automático para modificar el porcentaje.'
                      }
                      disabled={!canManageSettings || !igtfEnabled}
                    />
                  </div>

                  <InputField
                    label="Columnas del ticket térmico"
                    inputMode="numeric"
                    tabular
                    maxLength={2}
                    value={String(formValues['impresion.columnas_ticket'] ?? '42')}
                    onChange={(e) => {
                      setFormValues((prev) => ({
                        ...prev,
                        'impresion.columnas_ticket': e.target.value,
                      }));
                      if (settingsErrors['impresion.columnas_ticket']) {
                        setSettingsErrors((prev) => ({ ...prev, 'impresion.columnas_ticket': '' }));
                      }
                    }}
                    error={settingsErrors['impresion.columnas_ticket'] || null}
                    hint="Estándar POS-80C: 42 columnas (entre 32 y 80)"
                    disabled={!canManageSettings}
                  />
                </div>

                <InputField
                  label="Mensaje final del ticket"
                  maxLength={500}
                  value={String(formValues['impresion.pie_ticket'] ?? '')}
                  onChange={(e) => {
                    setFormValues((prev) => ({ ...prev, 'impresion.pie_ticket': e.target.value }));
                    if (settingsErrors['impresion.pie_ticket']) {
                      setSettingsErrors((prev) => ({ ...prev, 'impresion.pie_ticket': '' }));
                    }
                  }}
                  error={settingsErrors['impresion.pie_ticket'] || null}
                  hint="Aparece al pie del ticket impreso."
                  disabled={!canManageSettings}
                />

                <p className="text-[12px] text-ink-secondary">
                  La venta sin stock se mantiene habilitada con alerta visible en caja para que no pierdas ventas por diferencias pequeñas de conteo.
                </p>
              </div>

              {canManageSettings && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-subtle pt-4">
                  <div className="text-[13px] text-ink-secondary" aria-live="polite">
                    {isDirty ? 'Tienes cambios sin guardar.' : 'Todo está guardado.'}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {isDirty && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="md"
                        className="min-h-[44px]"
                        onClick={handleDiscardChanges}
                        disabled={savingSettings}
                      >
                        Descartar
                      </Button>
                    )}
                    <Button
                      type="submit"
                      variant="primary"
                      size="md"
                      className="min-h-[44px]"
                      isLoading={savingSettings}
                      disabled={!isDirty}
                    >
                      Guardar configuración
                    </Button>
                  </div>
                </div>
              )}
            </form>

            {/* Vista previa del ticket */}
            <aside className="flex flex-col gap-2 self-start rounded-lg border border-line-subtle bg-canvas p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-[13px] font-semibold text-ink-primary">
                  Vista previa del ticket
                </h3>
                <StatusBadge variant="neutral">{previewCols} col.</StatusBadge>
              </div>
              <div className="rounded-md border border-line-subtle bg-surface p-4 font-mono text-[12px] leading-relaxed text-ink-primary">
                <div className="text-center">
                  <p className="font-bold">{previewMerchant}</p>
                  {previewRif && <p className="text-ink-secondary">RIF: {previewRif}</p>}
                  {previewPhone && <p className="text-ink-secondary">Tel: {previewPhone}</p>}
                </div>
                <p className="my-2 border-t border-dashed border-line-strong" aria-hidden="true" />
                <div className="flex justify-between tabular-nums">
                  <span>1 × Producto ejemplo</span>
                  <span>$10,00</span>
                </div>
                <div className="flex justify-between text-ink-secondary tabular-nums">
                  <span>Total Bs. (ref.)</span>
                  <span>Bs. 521,89</span>
                </div>
                <p className="my-2 border-t border-dashed border-line-strong" aria-hidden="true" />
                <p className="whitespace-pre-wrap break-words text-center text-ink-secondary">
                  {previewFooter}
                </p>
              </div>
            </aside>
          </div>
        </section>
      )}

      {!loading && !error && data && activeTab === 'identidad' && (
        <BrandProfilesPanel
          canManageSettings={canManageSettings}
          values={data.valores}
          onSettingsUpdated={(next) => {
            setData(next);
            const mapped = mapServerValues(next.valores);
            setSavedValues(mapped);
            setFormValues(mapped);
          }}
          onBrandPaletteApplied={(palette) => {
            onBrandingUpdated({
              nombre: String(data.valores['comercio.nombre'] ?? 'Mostra'),
              rif: String(data.valores['comercio.rif'] ?? ''),
              ruta_logo: (data.valores['comercio.ruta_logo'] as string | null) ?? null,
              perfil_rubro: String(data.valores['perfil.rubro'] ?? 'general'),
              moneda_protagonista:
                data.valores['perfil.moneda_protagonista'] === 'VES' ? 'VES' : 'USD',
              marca: {
                usar_paleta_personalizada: palette.usar_paleta_personalizada,
                color_primario: palette.color_primario,
                color_acento: palette.color_acento,
                color_interactivo: palette.color_interactivo,
                fg_primario: palette.fg_primario ?? '#FFFFFF',
                fg_acento: palette.fg_acento ?? '#0A1136',
              },
            });
          }}
        />
      )}

      {!loading && !error && data && activeTab === 'comprobantes' && (
        <ReceiptBuilderPanel
          canManageSettings={canManageSettings}
          values={data.valores}
          onSettingsUpdated={(next) => {
            setData(next);
            const mapped = mapServerValues(next.valores);
            setSavedValues(mapped);
            setFormValues(mapped);
          }}
        />
      )}

      {!loading && !error && data && activeTab === 'habladores' && (
        <ShelfLabelsPanel
          merchantName={String(data.valores['comercio.nombre'] ?? '')}
          defaultCurrency={
            data.valores['perfil.moneda_protagonista'] === 'VES' ? 'VES' : 'USD'
          }
        />
      )}

      {!loading && !error && data && activeTab === 'impuestos' && (
        <section className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-subtle px-5 py-3.5">
            <div>
              <h2 className="text-[16px] font-bold text-ink-primary">Alícuotas de IVA</h2>
              <p className="text-[13px] text-ink-secondary">
                Impuestos disponibles para productos y mapeo hacia impresoras fiscales.
              </p>
            </div>
            {canManageSettings && (
              <Button
                variant="primary"
                size="md"
                className="min-h-[44px]"
                leftIcon={<PlusIcon size={16} />}
                onClick={openCreateTax}
              >
                Nuevo impuesto
              </Button>
            )}
          </div>

          {data.impuestos.length === 0 ? (
            <div className="p-6">
              <StateView
                kind="empty"
                title="No hay impuestos registrados"
                description="Crea al menos un impuesto activo y predeterminado para poder asignar precios y facturar."
              />
            </div>
          ) : isDesktop ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[14px]">
                <thead>
                  <tr className="border-b border-line-subtle bg-subtle text-[12px] font-semibold text-ink-secondary">
                    <th scope="col" className="px-4 py-3">Código</th>
                    <th scope="col" className="px-4 py-3">Nombre</th>
                    <th scope="col" className="px-4 py-3 text-right">Tasa (%)</th>
                    <th scope="col" className="px-4 py-3">Código fiscal</th>
                    <th scope="col" className="px-4 py-3">Estado</th>
                    {canManageSettings && (
                      <th scope="col" className="px-4 py-3 text-right">Acciones</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {data.impuestos.map((tax) => (
                    <tr key={tax.id} className="h-12 hover:bg-canvas">
                      <td className="px-4 py-2.5 font-mono text-[13px] font-semibold text-ink-primary">
                        {tax.codigo}
                      </td>
                      <td className="px-4 py-2.5 text-ink-primary">
                        <span>{tax.nombre}</span>
                        {tax.por_defecto && (
                          <span className="ml-2">
                            <StatusBadge variant="brand">Predeterminado</StatusBadge>
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-ink-primary tabular-nums">
                        {formatPercentVE(tax.tasa, 2)}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[13px] text-ink-secondary">
                        {tax.codigo_fiscal ?? '—'}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusBadge variant={tax.activo ? 'success' : 'neutral'}>
                          {tax.activo ? 'Activo' : 'Inactivo'}
                        </StatusBadge>
                      </td>
                      {canManageSettings && (
                        <td className="px-4 py-2.5 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="min-h-[44px]"
                            aria-label={`Editar impuesto ${tax.nombre}`}
                            leftIcon={<EditIcon size={16} />}
                            onClick={() => openEditTax(tax)}
                          >
                            Editar
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 p-3">
              {data.impuestos.map((tax) => (
                <DataCard
                  key={tax.id}
                  title={tax.nombre}
                  subtitle={tax.codigo}
                  badge={
                    <div className="flex flex-wrap items-center gap-1.5">
                      {tax.por_defecto && <StatusBadge variant="brand">Predeterminado</StatusBadge>}
                      <StatusBadge variant={tax.activo ? 'success' : 'neutral'}>
                        {tax.activo ? 'Activo' : 'Inactivo'}
                      </StatusBadge>
                    </div>
                  }
                  fields={[
                    { label: 'Tasa', value: formatPercentVE(tax.tasa, 2) },
                    { label: 'Cód. fiscal', value: tax.codigo_fiscal ?? '—', alignRight: true },
                  ]}
                  actions={
                    canManageSettings ? (
                      <Button
                        variant="secondary"
                        size="md"
                        className="min-h-[44px] w-full"
                        aria-label={`Editar impuesto ${tax.nombre}`}
                        leftIcon={<EditIcon size={16} />}
                        onClick={() => openEditTax(tax)}
                      >
                        Editar impuesto
                      </Button>
                    ) : undefined
                  }
                />
              ))}
            </div>
          )}
        </section>
      )}

      {!loading && !error && data && activeTab === 'terminales' && canManageSettings && (
        <section className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-subtle px-5 py-3.5">
            <div>
              <h2 className="text-[16px] font-bold text-ink-primary">
                Terminales y cajas registradas
              </h2>
              <p className="text-[13px] text-ink-secondary">
                Equipos dados de alta en el sistema, su almacén de descuento y el modo de impresión configurado.
              </p>
            </div>
          </div>

          {data.terminales.length === 0 ? (
            <div className="p-6">
              <StateView
                kind="empty"
                title="No hay terminales registradas"
                description="Las cajas físicas aparecerán aquí cuando se den de alta en el servidor local."
              />
            </div>
          ) : isDesktop ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[14px]">
                <thead>
                  <tr className="border-b border-line-subtle bg-subtle text-[12px] font-semibold text-ink-secondary">
                    <th scope="col" className="px-4 py-3">Código</th>
                    <th scope="col" className="px-4 py-3">Nombre</th>
                    <th scope="col" className="px-4 py-3">Almacén</th>
                    <th scope="col" className="px-4 py-3">Modo de impresión</th>
                    <th scope="col" className="px-4 py-3">Agente local</th>
                    <th scope="col" className="px-4 py-3">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {data.terminales.map((term) => (
                    <tr key={term.id} className="h-12 hover:bg-canvas">
                      <td className="px-4 py-2.5 font-mono text-[13px] font-semibold text-ink-primary">
                        {term.codigo}
                      </td>
                      <td className="px-4 py-2.5 text-ink-primary">{term.nombre}</td>
                      <td className="px-4 py-2.5 text-ink-secondary">
                        {term.almacen_por_defecto_id
                          ? (warehouseNameById.get(term.almacen_por_defecto_id) ?? 'Sin asignar')
                          : 'Por defecto'}
                      </td>
                      <td className="px-4 py-2.5 text-ink-secondary">
                        {PRINTER_MODE_LABELS[term.modo_impresora] ?? term.modo_impresora}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[12px] text-ink-secondary">
                        {term.url_agente_impresora ?? 'No configurada'}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusBadge variant={term.activo ? 'success' : 'neutral'}>
                          {term.activo ? 'Activa' : 'Inactiva'}
                        </StatusBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 p-3">
              {data.terminales.map((term) => (
                <DataCard
                  key={term.id}
                  title={term.nombre}
                  subtitle={`${term.codigo} · ${term.url_agente_impresora ?? 'Sin agente local'}`}
                  badge={
                    <StatusBadge variant={term.activo ? 'success' : 'neutral'}>
                      {term.activo ? 'Activa' : 'Inactiva'}
                    </StatusBadge>
                  }
                  fields={[
                    {
                      label: 'Almacén',
                      value: term.almacen_por_defecto_id
                        ? (warehouseNameById.get(term.almacen_por_defecto_id) ?? 'Sin asignar')
                        : 'Por defecto',
                    },
                    {
                      label: 'Impresora',
                      value: PRINTER_MODE_LABELS[term.modo_impresora] ?? term.modo_impresora,
                      alignRight: true,
                    },
                  ]}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {!loading && !error && activeTab === 'usuarios' && canManageUsers && (
        <section className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-subtle px-5 py-3.5">
            <div>
              <h2 className="text-[16px] font-bold text-ink-primary">Usuarios y roles</h2>
              <p className="text-[13px] text-ink-secondary">
                Permisos por rol: solo los administradores pueden ver costos, ganancias y reportes.
              </p>
            </div>
            <Button
              variant="primary"
              size="md"
              className="min-h-[44px]"
              leftIcon={<PlusIcon size={16} />}
              onClick={openCreateUser}
              disabled={roles.length === 0}
            >
              Nuevo usuario
            </Button>
          </div>

          {loadingUsers ? (
            <div className="p-5">
              <StateView kind="loading" skeletonLines={2} />
            </div>
          ) : usersError ? (
            <div className="p-6">
              <StateView
                kind="error"
                title="No se pudo cargar la lista de usuarios"
                description={usersError}
                actionLabel="Reintentar"
                onAction={() => void loadUsers()}
              />
            </div>
          ) : users.length === 0 ? (
            <div className="p-6">
              <StateView
                kind="empty"
                title="No hay usuarios registrados"
                description="Crea una cuenta para que el personal pueda abrir caja y facturar."
              />
            </div>
          ) : isDesktop ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[14px]">
                <thead>
                  <tr className="border-b border-line-subtle bg-subtle text-[12px] font-semibold text-ink-secondary">
                    <th scope="col" className="px-4 py-3">Usuario</th>
                    <th scope="col" className="px-4 py-3">Nombre completo</th>
                    <th scope="col" className="px-4 py-3">Rol</th>
                    <th scope="col" className="px-4 py-3">Último acceso</th>
                    <th scope="col" className="px-4 py-3">Estado</th>
                    <th scope="col" className="px-4 py-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {users.map((user) => (
                    <tr key={user.id} className="h-12 hover:bg-canvas">
                      <td className="px-4 py-2.5 font-mono text-[13px] font-semibold text-ink-primary">
                        {user.nombre_usuario}
                      </td>
                      <td className="px-4 py-2.5 text-ink-primary">{user.nombre_completo}</td>
                      <td className="px-4 py-2.5">
                        <StatusBadge
                          variant={user.rol_codigo === 'admin' ? 'brand' : 'neutral'}
                        >
                          {user.rol_nombre}
                        </StatusBadge>
                      </td>
                      <td className="px-4 py-2.5 text-[13px] text-ink-secondary tabular-nums">
                        {user.ultimo_acceso_en ? formatDateTimeVE(user.ultimo_acceso_en) : 'Sin accesos'}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusBadge variant={user.activo ? 'success' : 'danger'}>
                          {user.activo ? 'Activo' : 'Inactivo'}
                        </StatusBadge>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="min-h-[44px]"
                          aria-label={`Editar usuario ${user.nombre_usuario}`}
                          leftIcon={<EditIcon size={16} />}
                          onClick={() => openEditUser(user)}
                        >
                          Editar
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 p-3">
              {users.map((user) => (
                <DataCard
                  key={user.id}
                  title={user.nombre_completo}
                  subtitle={user.nombre_usuario}
                  badge={
                    <StatusBadge variant={user.activo ? 'success' : 'danger'}>
                      {user.activo ? 'Activo' : 'Inactivo'}
                    </StatusBadge>
                  }
                  fields={[
                    { label: 'Rol', value: user.rol_nombre },
                    {
                      label: 'Último acceso',
                      value: user.ultimo_acceso_en
                        ? formatDateTimeVE(user.ultimo_acceso_en)
                        : 'Sin accesos',
                      alignRight: true,
                    },
                  ]}
                  actions={
                    <Button
                      variant="secondary"
                      size="md"
                      className="min-h-[44px] w-full"
                      aria-label={`Editar usuario ${user.nombre_usuario}`}
                      leftIcon={<EditIcon size={16} />}
                      onClick={() => openEditUser(user)}
                    >
                      Editar usuario
                    </Button>
                  }
                />
              ))}
            </div>
          )}
        </section>
      )}

      {!loading && !error && activeTab === 'acerca' && (
        <section className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
          <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-2">
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <MonitorIcon size={20} className="text-ink-secondary" />
                <h2 className="text-[16px] font-bold text-ink-primary">Mostra</h2>
                <StatusBadge variant="neutral">v0.1.0</StatusBadge>
              </div>
              <p className="text-[14px] text-ink-secondary">
                Sistema de punto de venta bimonetario para red local, con control de caja, inventario, catálogo y reportes administrativos.
              </p>
              <dl className="grid grid-cols-2 gap-3 rounded-md border border-line-subtle bg-canvas p-4 text-[13px]">
                <div>
                  <dt className="text-ink-secondary">Comercio</dt>
                  <dd className="font-semibold text-ink-primary">
                    {String(savedValues['comercio.nombre'] ?? data?.valores['comercio.nombre'] ?? '—')}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-secondary">Moneda de referencia</dt>
                  <dd className="font-semibold text-ink-primary">USD / Bolívares (BCV)</dd>
                </div>
              </dl>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-[15px] font-bold text-ink-primary">Estado del servidor local</h3>
                <StatusBadge variant={connBadge.variant}>{connBadge.label}</StatusBadge>
              </div>
              <p className="text-[13px] text-ink-secondary">
                {statusDetail ?? 'Comunicación activa con el servidor en la red local.'}
              </p>
              {latencyMs !== null && (
                <p className="text-[13px] text-ink-secondary tabular-nums">
                  Tiempo de respuesta: <strong className="text-ink-primary">{latencyMs} ms</strong>
                </p>
              )}
              {onRefreshHealth && (
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  className="min-h-[44px]"
                  leftIcon={<RefreshIcon size={16} />}
                  onClick={onRefreshHealth}
                >
                  Verificar conexión
                </Button>
              )}
            </div>

            {canManageSettings && (
              <div className="space-y-3 border-t border-line-subtle pt-5 md:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[15px] font-bold text-ink-primary">Respaldo local</h3>
                    <p className="text-[13px] text-ink-secondary">
                      Copia de seguridad de base de datos MariaDB e imágenes de productos.
                    </p>
                  </div>
                  <StatusBadge
                    variant={
                      backupStatus?.estado === 'al_dia'
                        ? 'success'
                        : backupStatus?.estado === 'pendiente'
                          ? 'warning'
                          : 'neutral'
                    }
                  >
                    {backupStatus?.estado === 'al_dia'
                      ? 'Al día'
                      : backupStatus?.estado === 'pendiente'
                        ? 'Pendiente (> 24 h)'
                        : 'Sin respaldos'}
                  </StatusBadge>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line-subtle bg-canvas px-4 py-3 text-[13px] tabular-nums">
                  <div className="space-y-0.5 text-ink-secondary">
                    <p>
                      Último respaldo exitoso:{' '}
                      <strong className="text-ink-primary">
                        {backupStatus?.ultimo_exitoso_en
                          ? formatDateTimeVE(backupStatus.ultimo_exitoso_en)
                          : 'Ninguno registrado'}
                      </strong>
                    </p>
                    {backupStatus?.ultimo_exitoso_en && (
                      <p className="text-[12px]">
                        Tamaño: {formatBytes(backupStatus.tamano_bytes)} · BD:{' '}
                        {backupStatus.bd_incluida ? 'Incluida' : 'No volcada'} · Imágenes:{' '}
                        {backupStatus.archivos_uploads}
                      </p>
                    )}
                  </div>

                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    className="min-h-[44px]"
                    isLoading={runningBackup}
                    onClick={() => void handleRunBackupNow()}
                  >
                    Crear respaldo ahora
                  </Button>
                </div>
              </div>
            )}
          </div>

          <BrandAttribution />
        </section>
      )}

      {/* Confirmación cambio de pestaña con cambios sin guardar */}
      <ConfirmDialog
        isOpen={pendingTab !== null}
        title="Tienes cambios sin guardar"
        description="Si sales de esta pestaña perderás los cambios realizados en la configuración del comercio."
        confirmLabel="Descartar cambios"
        cancelLabel="Seguir editando"
        variant="danger"
        onCancel={() => setPendingTab(null)}
        onConfirm={() => {
          const target = pendingTab;
          setPendingTab(null);
          setFormValues(savedValues);
          setSettingsErrors({});
          if (target) setActiveTab(target);
        }}
      />

      {/* Confirmación eliminar logotipo */}
      <ConfirmDialog
        isOpen={confirmRemoveLogo}
        title="Quitar logotipo"
        description="El logotipo actual se eliminará de la barra superior y de los próximos tickets. ¿Deseas continuar?"
        confirmLabel="Sí, quitar"
        variant="danger"
        isConfirming={removingLogo}
        onCancel={() => setConfirmRemoveLogo(false)}
        onConfirm={() => void handleRemoveLogo()}
      />

      {/* Modal Impuesto */}
      <FormModal
        isOpen={taxModalOpen}
        title={editingTax ? 'Editar impuesto' : 'Nuevo impuesto'}
        subtitle="Configura la alícuota y el código para impresoras fiscales."
        onClose={() => setTaxModalOpen(false)}
        onSubmit={(e) => void handleSaveTax(e)}
        submitLabel={editingTax ? 'Guardar cambios' : 'Crear impuesto'}
        isSubmitting={savingTax}
        submitDisabled={Object.keys(liveTaxErrors).length > 0}
        errorMessage={taxModalError}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <InputField
            label="Código"
            maxLength={30}
            value={taxCode}
            onChange={(e) => {
              setTaxCode(e.target.value.toUpperCase());
              if (taxFieldErrors.codigo) setTaxFieldErrors((prev) => ({ ...prev, codigo: '' }));
            }}
            error={taxFieldErrors.codigo || liveTaxErrors.codigo || null}
            placeholder="Ej. IVA_16"
            disabled={Boolean(editingTax)}
          />
          <InputField
            label="Tasa (%)"
            inputMode="decimal"
            tabular
            maxLength={10}
            value={taxRate}
            onChange={(e) => {
              setTaxRate(e.target.value);
              if (taxFieldErrors.tasa) setTaxFieldErrors((prev) => ({ ...prev, tasa: '' }));
            }}
            error={taxFieldErrors.tasa || liveTaxErrors.tasa || null}
            placeholder="Ej. 16,0000"
          />
        </div>
        <InputField
          label="Nombre descriptivo"
          maxLength={80}
          value={taxName}
          onChange={(e) => {
            setTaxName(e.target.value);
            if (taxFieldErrors.nombre) setTaxFieldErrors((prev) => ({ ...prev, nombre: '' }));
          }}
          error={taxFieldErrors.nombre || liveTaxErrors.nombre || null}
          placeholder="Ej. IVA General (16%)"
        />
        <InputField
          label="Código fiscal (impresora)"
          maxLength={10}
          value={taxFiscalCode}
          onChange={(e) => {
            setTaxFiscalCode(e.target.value);
            if (taxFieldErrors.codigo_fiscal) {
              setTaxFieldErrors((prev) => ({ ...prev, codigo_fiscal: '' }));
            }
          }}
          error={taxFieldErrors.codigo_fiscal || null}
          placeholder="0, 1 o 2"
          hint="0 = Exento, 1 = General, 2 = Reducido"
        />
        <div className="flex flex-col gap-1 pt-1">
          <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[14px]">
            <input
              type="checkbox"
              checked={taxDefault}
              disabled={!taxActive}
              onChange={(e) => setTaxDefault(e.target.checked)}
              className="h-4 w-4 rounded-xs"
            />
            <span>Usar como impuesto predeterminado para nuevos productos</span>
          </label>
          <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[14px]">
            <input
              type="checkbox"
              checked={taxActive}
              disabled={taxDefault}
              onChange={(e) => setTaxActive(e.target.checked)}
              className="h-4 w-4 rounded-xs"
            />
            <span>Impuesto activo</span>
          </label>
          {taxFieldErrors.por_defecto && (
            <p className="text-[12px] text-status-danger">{taxFieldErrors.por_defecto}</p>
          )}
          <p className="text-[12px] text-ink-secondary">
            Siempre debe existir al menos un impuesto activo y predeterminado.
          </p>
        </div>
      </FormModal>

      {/* Confirmación cambio de alícuota */}
      <ConfirmDialog
        isOpen={confirmTaxRateChange !== null}
        title="Confirmar cambio de alícuota"
        description={
          editingTax && confirmTaxRateChange !== null
            ? `La tasa de "${editingTax.nombre}" cambiará de ${formatPercentVE(editingTax.tasa, 2)} a ${formatPercentVE(confirmTaxRateChange, 2)}. Las ventas ya emitidas no se modifican; solo aplicará a ventas nuevas.`
            : ''
        }
        confirmLabel="Sí, actualizar tasa"
        variant="primary"
        isConfirming={savingTax}
        onCancel={() => setConfirmTaxRateChange(null)}
        onConfirm={() => {
          if (confirmTaxRateChange !== null) {
            void executeSaveTax(confirmTaxRateChange);
          }
        }}
      />

      {/* Modal Usuario */}
      <FormModal
        isOpen={userModalOpen}
        title={editingUser ? 'Editar usuario' : 'Nuevo usuario'}
        subtitle="Asigna el rol correspondiente para definir sus permisos en el sistema."
        onClose={() => setUserModalOpen(false)}
        onSubmit={(e) => void handleSaveUser(e)}
        submitLabel={editingUser ? 'Guardar cambios' : 'Crear usuario'}
        isSubmitting={savingUser}
        submitDisabled={Object.keys(liveUserErrors).length > 0}
        errorMessage={userModalError}
      >
        <InputField
          label="Nombre de usuario"
          autoComplete="off"
          maxLength={60}
          value={userUsername}
          onChange={(e) => {
            setUserUsername(e.target.value.toLowerCase());
            if (userFieldErrors.nombre_usuario) {
              setUserFieldErrors((prev) => ({ ...prev, nombre_usuario: '' }));
            }
          }}
          error={userFieldErrors.nombre_usuario || liveUserErrors.nombre_usuario || null}
          placeholder="Ej. cajero01"
          disabled={Boolean(editingUser)}
          hint="Minúsculas sin espacios (3 a 60 caracteres)"
        />
        <InputField
          label="Nombre completo"
          autoComplete="off"
          maxLength={120}
          value={userFullName}
          onChange={(e) => {
            setUserFullName(e.target.value);
            if (userFieldErrors.nombre_completo) {
              setUserFieldErrors((prev) => ({ ...prev, nombre_completo: '' }));
            }
          }}
          error={userFieldErrors.nombre_completo || null}
          placeholder="Ej. María González"
        />
        <SelectField
          label="Rol asignado"
          value={userRoleId}
          disabled={isEditingSelf && editingUser?.rol_codigo === 'admin'}
          onChange={(e) => {
            setUserRoleId(e.target.value);
            if (userFieldErrors.rol_id) setUserFieldErrors((prev) => ({ ...prev, rol_id: '' }));
          }}
          error={userFieldErrors.rol_id || null}
          options={roles.map((r) => ({ value: String(r.id), label: r.nombre }))}
        />
        <div className="space-y-3">
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <InputField
                label={editingUser ? 'Nueva contraseña (opcional)' : 'Contraseña'}
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                maxLength={128}
                value={userPassword}
                onChange={(e) => {
                  setUserPassword(e.target.value);
                  if (userFieldErrors.clave) {
                    setUserFieldErrors((prev) => ({ ...prev, clave: '' }));
                  }
                }}
                error={userFieldErrors.clave || liveUserErrors.clave || null}
                hint="Mínimo 8 caracteres"
              />
            </div>
            <Button
              type="button"
              variant="secondary"
              size="md"
              className="min-h-[44px] shrink-0"
              onClick={() => setShowPassword((prev) => !prev)}
            >
              {showPassword ? 'Ocultar' : 'Mostrar'}
            </Button>
          </div>
          <InputField
            label={editingUser ? 'Confirmar nueva contraseña' : 'Confirmar contraseña'}
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            maxLength={128}
            value={userPasswordConfirm}
            onChange={(e) => {
              setUserPasswordConfirm(e.target.value);
              if (userFieldErrors.clave_confirm) {
                setUserFieldErrors((prev) => ({ ...prev, clave_confirm: '' }));
              }
            }}
            error={userFieldErrors.clave_confirm || liveUserErrors.clave_confirm || null}
          />
        </div>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[14px]">
          <input
            type="checkbox"
            checked={userActive}
            disabled={isEditingSelf}
            onChange={(e) => setUserActive(e.target.checked)}
            className="h-4 w-4 rounded-xs"
          />
          <span>Cuenta activa</span>
        </label>
        {isEditingSelf && (
          <p className="text-[12px] text-ink-secondary">
            No puedes desactivar tu propia cuenta ni quitarte el rol de administrador mientras tengas la sesión abierta.
          </p>
        )}
      </FormModal>

      {/* Confirmación cambio de rol / desactivación */}
      <ConfirmDialog
        isOpen={confirmUserChangeMsg !== null}
        title="Confirmar cambio en cuenta"
        description={confirmUserChangeMsg ?? ''}
        confirmLabel="Sí, aplicar cambio"
        variant="danger"
        isConfirming={savingUser}
        onCancel={() => setConfirmUserChangeMsg(null)}
        onConfirm={() => void executeSaveUser()}
      />
    </div>
  );
}
