import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiClientError } from '../../shared/api/client';
import {
  Button,
  DataCard,
  EditIcon,
  FormModal,
  InputField,
  PlusIcon,
  ScreenHeader,
  SearchFilterBar,
  SelectField,
  StateView,
  StatusBadge,
  useToast,
} from '../../shared/components';
import { useDebouncedCheck } from '../../shared/hooks';
import { customersApi } from './customersApi';
import type { CustomerItem, DocumentType } from './customerTypes';

export interface CustomersViewProps {
  canManage: boolean;
}

const DOC_TYPE_OPTIONS = [
  { value: 'V', label: 'V - Venezolano' },
  { value: 'E', label: 'E - Extranjero' },
  { value: 'J', label: 'J - Jurídico' },
  { value: 'G', label: 'G - Gubernamental' },
  { value: 'P', label: 'P - Pasaporte' },
];

export function CustomersView({ canManage }: CustomersViewProps) {
  const { showToast } = useToast();
  const reqSeqRef = useRef(0);
  const [items, setItems] = useState<CustomerItem[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerItem | null>(null);
  const [docType, setDocType] = useState<DocumentType>('V');
  const [docNumber, setDocNumber] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [creditLimitUsd, setCreditLimitUsd] = useState('0.00');
  const [creditDays, setCreditDays] = useState('0');
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitAttempted, setSubmitAttempted] = useState(false);

  const markTouched = (field: string) => {
    setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
  };

  const docFormatError = (() => {
    const clean = docNumber.trim();
    if (clean === '') return submitAttempted || touched.docNumber ? 'Ingresa el número de cédula o RIF.' : null;
    if (clean.length > 20) return 'Máximo 20 caracteres.';
    if (docType !== 'P' && /[^0-9]/.test(clean)) return 'Usa solo números, sin guiones ni letras.';
    if (docType === 'P' && !/^[A-Za-z0-9]+$/.test(clean)) return 'Usa solo letras y números.';
    if ((submitAttempted || touched.docNumber) && clean.length < 5) {
      return 'Ingresa al menos 5 caracteres.';
    }
    return null;
  })();

  const isEditingSameDoc =
    editing !== null &&
    editing.tipo_documento === docType &&
    editing.numero_documento.toUpperCase() === docNumber.trim().toUpperCase();

  const docAvailability = useDebouncedCheck({
    value: `${docType}:${docNumber.trim()}`,
    enabled:
      modalOpen &&
      !docFormatError &&
      docNumber.trim().length >= 5 &&
      !isEditingSameDoc,
    minLength: 7,
    delayMs: 380,
    check: async (_val, signal) => {
      try {
        const res = await customersApi.findByDocument(docType, docNumber.trim(), {
          signal,
          silentErrorReport: true,
        });
        if (editing && res.data.id === editing.id) return null;
        return `Ya existe el cliente "${res.data.nombre}" con ese documento.`;
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 404) {
          return null;
        }
        throw err;
      }
    },
  });

  const nameError = (() => {
    const clean = name.trim();
    if (clean === '') return submitAttempted || touched.name ? 'Ingresa el nombre o razón social.' : null;
    if (clean.length > 160) return 'Máximo 160 caracteres.';
    return null;
  })();

  const emailError = (() => {
    const clean = email.trim();
    if (clean === '') return null;
    if (
      (submitAttempted || touched.email || clean.includes('@')) &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)
    ) {
      return 'Ingresa un correo electrónico válido.';
    }
    return null;
  })();

  const creditLimitError = (() => {
    const clean = creditLimitUsd.trim().replace(',', '.');
    if (clean === '') return null;
    if (!/^\d+(\.\d{1,2})?$/.test(clean)) {
      return 'Usa un monto válido con hasta 2 decimales (ej. 50.00).';
    }
    return null;
  })();

  const creditDaysError = (() => {
    const clean = creditDays.trim();
    if (clean === '') return null;
    if (!/^\d+$/.test(clean) || Number(clean) > 365) {
      return 'Ingresa un entero entre 0 y 365 días.';
    }
    return null;
  })();

  const docError = docFormatError ?? docAvailability.error;
  const hasBlockingFieldError = Boolean(
    docError ||
      nameError ||
      emailError ||
      creditLimitError ||
      creditDaysError ||
      docAvailability.isChecking,
  );

  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedSearch(search), 220);
    return () => window.clearTimeout(id);
  }, [search]);

  const loadCustomers = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await customersApi.list({ q: debouncedSearch, limite: 100 });
      if (seq !== reqSeqRef.current) return;
      setItems(res.data.items);
      setTotalItems(res.data.total ?? res.data.items.length);
    } catch (err) {
      if (seq !== reqSeqRef.current) return;
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'No fue posible consultar el listado de clientes.',
      );
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [debouncedSearch]);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  const openCreate = () => {
    setEditing(null);
    setDocType('V');
    setDocNumber('');
    setName('');
    setPhone('');
    setEmail('');
    setAddress('');
    setCreditLimitUsd('0.00');
    setCreditDays('0');
    setActive(true);
    setFormError(null);
    setTouched({});
    setSubmitAttempted(false);
    setModalOpen(true);
  };

  const openEdit = (customer: CustomerItem) => {
    setEditing(customer);
    setDocType(customer.tipo_documento);
    setDocNumber(customer.numero_documento);
    setName(customer.nombre);
    setPhone(customer.telefono ?? '');
    setEmail(customer.correo ?? '');
    setAddress(customer.direccion ?? '');
    setCreditLimitUsd(customer.limite_credito_usd ?? '0.00');
    setCreditDays(String(customer.dias_credito ?? 0));
    setActive(customer.activo);
    setFormError(null);
    setTouched({});
    setSubmitAttempted(false);
    setModalOpen(true);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitAttempted(true);
    if (hasBlockingFieldError || docNumber.trim().length < 5 || name.trim() === '') {
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        tipo_documento: docType,
        numero_documento: docNumber.trim(),
        nombre: name.trim(),
        telefono: phone.trim() || null,
        correo: email.trim() || null,
        direccion: address.trim() || null,
        limite_credito_usd: creditLimitUsd.trim() || '0.00',
        dias_credito: parseInt(creditDays, 10) || 0,
        activo: active,
      };
      if (editing) {
        await customersApi.update(editing.id, payload);
        showToast('Cliente actualizado', 'success');
      } else {
        await customersApi.create(payload);
        showToast('Cliente registrado', 'success');
      }
      setModalOpen(false);
      void loadCustomers();
    } catch (err) {
      setFormError(
        err instanceof ApiClientError
          ? err.message
          : 'Ocurrió un error al guardar el cliente.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div data-tour="customers-header">
        <ScreenHeader
          title="Clientes"
          subtitle="Directorio de cédulas y RIF para facturación y comprobantes."
        action={
          canManage ? (
            <Button
              variant="primary"
              size="md"
              className="min-h-[44px]"
              leftIcon={<PlusIcon size={16} />}
              onClick={openCreate}
            >
              Nuevo cliente
            </Button>
          ) : undefined
        }
      />
      </div>

      <div className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
        <SearchFilterBar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Buscar por nombre, cédula, RIF o teléfono..."
        />

        {loading ? (
          <div className="p-6">
            <StateView
              kind="loading"
              title="Cargando clientes"
              description="Consultando directorio local en MariaDB."
            />
          </div>
        ) : error ? (
          <div className="p-6">
            <StateView
              kind="error"
              title="No se pudieron cargar los clientes"
              description={error}
              actionLabel="Reintentar"
              onAction={() => void loadCustomers()}
            />
          </div>
        ) : items.length === 0 ? (
          <div className="p-6">
            <StateView
              kind="empty"
              title="Sin clientes registrados"
              description={
                debouncedSearch
                  ? 'No hay coincidencias para tu búsqueda. Ajusta el término e intenta de nuevo.'
                  : 'Agrega tu primer cliente para asociar cédula o RIF al momento de cobrar.'
              }
              actionLabel={canManage && !debouncedSearch ? 'Registrar cliente' : undefined}
              onAction={canManage && !debouncedSearch ? openCreate : undefined}
            />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 p-3 sm:hidden">
              {items.map((c) => (
                <DataCard
                  key={c.id}
                  title={c.nombre}
                  subtitle={c.documento_completo}
                  badge={
                    <StatusBadge variant={c.activo ? 'success' : 'neutral'}>
                      {c.activo ? 'Activo' : 'Inactivo'}
                    </StatusBadge>
                  }
                  fields={[
                    { label: 'Teléfono', value: c.telefono || 'Sin teléfono' },
                    { label: 'Dirección', value: c.direccion || 'No indicada' },
                  ]}
                  actions={
                    canManage ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="min-h-[44px]"
                        leftIcon={<EditIcon size={16} />}
                        onClick={() => openEdit(c)}
                      >
                        Editar
                      </Button>
                    ) : undefined
                  }
                />
              ))}
            </div>

            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[640px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-line-subtle bg-subtle text-[12px] font-semibold text-ink-secondary">
                    <th className="px-4 py-3">Documento</th>
                    <th className="px-4 py-3">Nombre o razón social</th>
                    <th className="px-4 py-3">Teléfono</th>
                    <th className="px-4 py-3">Estado</th>
                    {canManage && <th className="px-4 py-3 text-right">Acciones</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle text-[14px]">
                  {items.map((c) => (
                    <tr key={c.id} className="transition-colors hover:bg-subtle/60">
                      <td className="px-4 py-3 font-mono text-[13px] font-semibold text-ink-primary tabular-nums">
                        {c.documento_completo}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-ink-primary">{c.nombre}</p>
                        {c.direccion && (
                          <p className="text-[12px] text-ink-secondary">{c.direccion}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-ink-secondary tabular-nums">
                        {c.telefono || 'Sin teléfono'}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge variant={c.activo ? 'success' : 'neutral'}>
                          {c.activo ? 'Activo' : 'Inactivo'}
                        </StatusBadge>
                      </td>
                      {canManage && (
                        <td className="px-4 py-3 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            leftIcon={<EditIcon size={16} />}
                            onClick={() => openEdit(c)}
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

            {totalItems > items.length && (
              <div className="border-t border-line-subtle bg-canvas px-4 py-2.5 text-[12px] font-medium text-ink-secondary tabular-nums">
                Mostrando {items.length} de {totalItems} clientes. Usa el buscador para acotar el listado.
              </div>
            )}
          </>
        )}
      </div>

      <FormModal
        isOpen={modalOpen}
        title={editing ? 'Editar cliente' : 'Registrar cliente'}
        subtitle="La combinación de tipo y número de documento debe ser única."
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editing ? 'Guardar cambios' : 'Guardar cliente'}
        isSubmitting={saving}
        submitDisabled={Boolean(docError || nameError || emailError || creditLimitError || creditDaysError)}
        errorMessage={formError}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <SelectField
            label="Tipo"
            value={docType}
            onChange={(e) => setDocType(e.target.value as DocumentType)}
            options={DOC_TYPE_OPTIONS}
          />
          <div className="sm:col-span-2">
            <InputField
              label="Número de cédula o RIF"
              hint={
                docAvailability.isChecking
                  ? 'Verificando disponibilidad...'
                  : docAvailability.status === 'valid'
                    ? 'Documento disponible'
                    : 'Sin guiones ni espacios'
              }
              error={docError}
              value={docNumber}
              onChange={(e) => setDocNumber(e.target.value.replace(/[\s-]+/g, ''))}
              onBlur={() => markTouched('docNumber')}
              placeholder="Ej. 18456123"
              required
              autoFocus
            />
          </div>
        </div>

        <InputField
          label="Nombre completo o razón social"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => markTouched('name')}
          error={nameError}
          placeholder="Ej. María Fernanda Pérez"
          required
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <InputField
            label="Teléfono"
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="0412-0000000"
          />
          <InputField
            label="Correo electrónico"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onBlur={() => markTouched('email')}
            error={emailError}
            placeholder="cliente@correo.com"
          />
        </div>

        <InputField
          label="Dirección fiscal"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="Opcional"
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <InputField
            label="Límite de crédito USD"
            inputMode="decimal"
            tabular
            hint="0,00 = sin límite configurado"
            value={creditLimitUsd}
            onChange={(e) => setCreditLimitUsd(e.target.value)}
            error={creditLimitError}
          />
          <InputField
            label="Días de crédito"
            inputMode="numeric"
            tabular
            hint="Ej. 15 o 30 días"
            value={creditDays}
            onChange={(e) => setCreditDays(e.target.value.replace(/\D/g, ''))}
            error={creditDaysError}
          />
        </div>

        {editing && (
          <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[13px] font-medium text-ink-primary">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="h-4 w-4 rounded-xs border-line-strong accent-brand-primary"
            />
            <span>Cliente activo para facturación</span>
          </label>
        )}
      </FormModal>
    </div>
  );
}
