import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Button,
  DmrAttribution,
  DocumentField,
  InputField,
  joinDocumentString,
  Modal,
  packVePhone,
  PhoneVeField,
  PlusIcon,
  SelectField,
  splitDocumentString,
  splitVePhone,
  StatusBadge,
  StoreMark,
  UploadIcon,
  useToast,
  validateOptionalVePhone,
  type DocumentType,
  type VePhonePrefix,
} from '../../design-system';
import { authApi, type RoleItem, type UserRecord } from '../../shared/api/authApi';
import { ApiClientError, resolveMediaUrl } from '../../shared/api/client';
import { settingsApi, type BackupStatus, type TerminalItem, type WarehouseItem } from '../../shared/api/settingsApi';
import { Link } from '../../shared/router/Router';
import { prepareSingleWebpFormData } from '../../shared/utils/imageWebp';
import { formatDateTimeVE } from '../../shared/utils/localeVe';
import { useAuth } from '../auth/AuthContext';
import { GestionLayout } from './GestionLayout';
import { TerminalesSection } from './TerminalesSection';

export function ConfiguracionPage() {
  const { branding, refreshBranding } = useAuth();
  const { notify } = useToast();

  const initialRif = splitDocumentString(branding.rif, 'J', { allowCheckDash: true });
  const initialPhone = splitVePhone(branding.telefono, '0412');
  const [nombre, setNombre] = useState(branding.nombre);
  const [rifType, setRifType] = useState<DocumentType>(initialRif.type);
  const [rifNumber, setRifNumber] = useState(initialRif.number);
  const [phonePrefix, setPhonePrefix] = useState<VePhonePrefix>(initialPhone.prefix);
  const [phoneNumber, setPhoneNumber] = useState(initialPhone.number);
  const [direccion, setDireccion] = useState('');
  const [pieTicket, setPieTicket] = useState('');
  const [cierreCiego, setCierreCiego] = useState(false);
  const [savingBrand, setSavingBrand] = useState(false);

  const [users, setUsers] = useState<UserRecord[]>([]);
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [terminals, setTerminals] = useState<TerminalItem[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseItem[]>([]);
  const [backup, setBackup] = useState<BackupStatus | null>(null);
  const [runningBackup, setRunningBackup] = useState(false);

  const [userModalOpen, setUserModalOpen] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRoleId, setNewRoleId] = useState('');
  const [savingUser, setSavingUser] = useState(false);

  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [sRes, uRes, rRes, bRes] = await Promise.all([
        settingsApi.getAll(),
        authApi.listUsers(),
        authApi.listRoles(),
        settingsApi.getBackupStatus(),
      ]);
      const v = sRes.data.valores;
      setNombre(String(v['comercio.nombre'] ?? ''));
      const parsedRif = splitDocumentString(String(v['comercio.rif'] ?? ''), 'J', {
        allowCheckDash: true,
      });
      setRifType(parsedRif.type);
      setRifNumber(parsedRif.number);
      const parsedPhone = splitVePhone(String(v['comercio.telefono'] ?? ''), '0412');
      setPhonePrefix(parsedPhone.prefix);
      setPhoneNumber(parsedPhone.number);
      setDireccion(String(v['comercio.direccion'] ?? ''));
      setPieTicket(String(v['impresion.pie_ticket'] ?? ''));
      setCierreCiego(v['caja.cierre_ciego'] === true);
      setTerminals(sRes.data.terminales ?? []);
      setWarehouses(sRes.data.almacenes ?? []);

      // En Mostra v2 no se exponen ni gestionan usuarios soporte ni supervisor en la UI comercial
      setUsers(uRes.data.filter((u) => u.rol_codigo === 'admin' || u.rol_codigo === 'cajero'));
      const allowedRoles = rRes.data.filter((r) => r.codigo === 'admin' || r.codigo === 'cajero');
      setRoles(allowedRoles);
      if (allowedRoles[0]) setNewRoleId(String(allowedRoles[0].id));
      setBackup(bRes.data);
    } catch {
      // Silencioso si algun recurso falla
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveBrand = async (event: FormEvent) => {
    event.preventDefault();
    const packedPhone = packVePhone(phonePrefix, phoneNumber);
    const phoneErr = validateOptionalVePhone(packedPhone);
    if (phoneErr) {
      notify({ variant: 'error', title: phoneErr });
      return;
    }
    setSavingBrand(true);
    try {
      await settingsApi.updateValues({
        'comercio.nombre': nombre.trim(),
        'comercio.rif': joinDocumentString(rifType, rifNumber),
        'comercio.telefono': packedPhone,
        'comercio.direccion': direccion.trim(),
        'impresion.pie_ticket': pieTicket.trim(),
        'caja.cierre_ciego': cierreCiego,
      });
      await refreshBranding();
      notify({ variant: 'success', title: 'Configuración guardada' });
    } catch (err) {
      notify({
        variant: 'error',
        title: 'No se pudo guardar',
        description: err instanceof ApiClientError ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setSavingBrand(false);
    }
  };

  const handleUploadLogo = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const fd = await prepareSingleWebpFormData(file, 'logo', 320);
      await settingsApi.uploadLogo(fd);
      await refreshBranding();
      notify({ variant: 'success', title: 'Logo actualizado' });
    } catch (err) {
      notify({
        variant: 'error',
        title: 'Error al subir logo',
        description: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      event.target.value = '';
    }
  };

  const handleCreateUser = async (event: FormEvent) => {
    event.preventDefault();
    if (!newUsername.trim() || !newFullName.trim() || !newPassword || !newRoleId) {
      notify({ variant: 'error', title: 'Completa todos los campos del usuario' });
      return;
    }
    setSavingUser(true);
    try {
      await authApi.createUser({
        nombre_usuario: newUsername.trim().toLowerCase(),
        nombre_completo: newFullName.trim(),
        clave: newPassword,
        rol_id: Number(newRoleId),
        activo: true,
      });
      setUserModalOpen(false);
      setNewUsername('');
      setNewFullName('');
      setNewPassword('');
      notify({ variant: 'success', title: 'Usuario creado' });
      void loadAll();
    } catch (err) {
      notify({
        variant: 'error',
        title: 'No se pudo crear el usuario',
        description: err instanceof ApiClientError ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setSavingUser(false);
    }
  };

  const handleRunBackup = async () => {
    setRunningBackup(true);
    try {
      const res = await settingsApi.runBackupNow();
      setBackup(res.data);
      notify({ variant: 'success', title: 'Respaldo completado' });
    } catch (err) {
      notify({
        variant: 'error',
        title: 'No se pudo generar el respaldo',
        description: err instanceof ApiClientError ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setRunningBackup(false);
    }
  };

  return (
    <GestionLayout
      title="Configuración"
      subtitle="Identidad del negocio, usuarios, respaldos y asistente inicial"
    >
      <div className="space-y-6 max-w-[980px]">
        {/* Identidad del comercio */}
        <section className="rounded-[var(--radius-xl)] border border-border-subtle bg-surface p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <StoreMark
                name={nombre || branding.nombre}
                logoUrl={resolveMediaUrl(branding.ruta_logo)}
                size="lg"
                tone="navy"
              />
              <div>
                <h2 className="text-[17px] font-bold text-ink-primary">Identidad del comercio</h2>
                <p className="text-[13px] text-ink-secondary">
                  Aparece en Login, Caja, Gestión y tickets térmicos.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => void handleUploadLogo(e)}
              />
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<UploadIcon size={14} />}
                onClick={() => logoInputRef.current?.click()}
              >
                Cambiar logo
              </Button>
              <Link to="/configurar">
                <Button variant="ghost" size="sm">
                  Asistente inicial
                </Button>
              </Link>
            </div>
          </div>

          <form onSubmit={(e) => void handleSaveBrand(e)} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <InputField label="Nombre comercial" value={nombre} onChange={(e) => setNombre(e.target.value)} />
              <DocumentField
                docType={rifType}
                docNumber={rifNumber}
                onDocTypeChange={setRifType}
                onDocNumberChange={setRifNumber}
                docTypes={['J', 'G', 'V', 'E', 'P']}
                numberLabel="RIF"
                allowCheckDash
              />
              <PhoneVeField
                prefix={phonePrefix}
                number={phoneNumber}
                onPrefixChange={setPhonePrefix}
                onNumberChange={setPhoneNumber}
                label="Teléfono"
              />
              <InputField label="Dirección fiscal" value={direccion} onChange={(e) => setDireccion(e.target.value)} />
              <InputField
                label="Pie de ticket"
                value={pieTicket}
                onChange={(e) => setPieTicket(e.target.value)}
                containerClassName="sm:col-span-2"
              />
            </div>

            <label className="inline-flex items-center gap-2 text-[13px] cursor-pointer">
              <input
                type="checkbox"
                checked={cierreCiego}
                onChange={(e) => setCierreCiego(e.target.checked)}
              />
              <span>Activar cierre ciego en caja (oculta el esperado al cajero)</span>
            </label>

            <div className="flex justify-end">
              <Button type="submit" variant="primary" loading={savingBrand}>
                Guardar cambios
              </Button>
            </div>
          </form>
        </section>

        {/* Cajas y terminales (Multi-caja) */}
        <TerminalesSection
          terminals={terminals}
          warehouses={warehouses}
          onChanged={loadAll}
        />

        {/* Usuarios activos (admin / cajero) */}
        <section className="rounded-[var(--radius-xl)] border border-border-subtle bg-surface overflow-hidden">
          <div className="px-6 py-4 border-b border-border-subtle flex items-center justify-between">
            <h2 className="text-[17px] font-bold text-ink-primary">Usuarios y roles</h2>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<PlusIcon size={14} />}
              onClick={() => setUserModalOpen(true)}
            >
              Nuevo usuario
            </Button>
          </div>
          <ul className="divide-y divide-border-subtle">
            {users.map((u) => (
              <li key={u.id} className="px-6 py-3 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[14px] font-semibold text-ink-primary">{u.nombre_completo}</p>
                  <p className="text-[12px] font-mono text-ink-muted">@{u.nombre_usuario}</p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge variant={u.rol_codigo === 'admin' ? 'brand' : 'neutral'}>
                    {u.rol_codigo === 'admin' ? 'Admin' : 'Cajero'}
                  </StatusBadge>
                  <StatusBadge variant={u.activo ? 'success' : 'danger'}>
                    {u.activo ? 'Activo' : 'Inactivo'}
                  </StatusBadge>
                </div>
              </li>
            ))}
          </ul>
        </section>

        {/* Respaldos locales */}
        <section className="rounded-[var(--radius-xl)] border border-border-subtle bg-surface p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-[17px] font-bold text-ink-primary">Respaldos de seguridad</h2>
            <p className="text-[13px] text-ink-secondary">
              {backup?.ultimo_exitoso_en
                ? `Último respaldo exitoso: ${formatDateTimeVE(backup.ultimo_exitoso_en)}`
                : 'Aún no se ha ejecutado un respaldo manual.'}
            </p>
          </div>
          <Button variant="primary" loading={runningBackup} onClick={() => void handleRunBackup()}>
            Generar respaldo ahora
          </Button>
        </section>

        {/* Firma DMR Stack permitida en Acerca de / Configuración */}
        <div className="pt-2 flex items-center justify-between">
          <DmrAttribution prefix="Mostra v2.0" suffix="Punto de venta en red local" />
        </div>
      </div>

      <Modal
        open={userModalOpen}
        onClose={() => setUserModalOpen(false)}
        title="Crear usuario"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setUserModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" form="user-create-form" variant="primary" loading={savingUser}>
              Guardar usuario
            </Button>
          </>
        }
      >
        <form id="user-create-form" onSubmit={(e) => void handleCreateUser(e)} className="space-y-3.5">
          <InputField
            label="Nombre completo"
            required
            value={newFullName}
            onChange={(e) => setNewFullName(e.target.value)}
          />
          <InputField
            label="Usuario"
            required
            mono
            value={newUsername}
            onChange={(e) => setNewUsername(e.target.value)}
          />
          <InputField
            label="Contraseña"
            type="password"
            required
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <SelectField
            label="Rol"
            value={newRoleId}
            onChange={(e) => setNewRoleId(e.target.value)}
          >
            {roles.map((r) => (
              <option key={r.id} value={String(r.id)}>
                {r.codigo === 'admin' ? 'Administrador' : 'Cajero'}
              </option>
            ))}
          </SelectField>
        </form>
      </Modal>
    </GestionLayout>
  );
}
