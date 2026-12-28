import { useEffect, useState, type FormEvent } from 'react';
import {
  Button,
  CheckIcon,
  DocumentField,
  formatVePhoneDisplay,
  InputField,
  Modal,
  packVePhone,
  PhoneVeField,
  PlusIcon,
  SearchIcon,
  StateView,
  UserIcon,
  validateOptionalVePhone,
  type VePhonePrefix,
} from '../../design-system';
import { ApiClientError } from '../../shared/api/client';
import {
  customersApi,
  type CustomerItem,
  type DocumentType,
} from '../../shared/api/customersApi';

export interface CustomerModalProps {
  open: boolean;
  selectedCustomer: CustomerItem | null;
  onSelect: (customer: CustomerItem | null) => void;
  onClose: () => void;
}

export function CustomerModal({
  open,
  selectedCustomer,
  onSelect,
  onClose,
}: CustomerModalProps) {
  const [mode, setMode] = useState<'search' | 'create'>('search');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<CustomerItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Estado formulario crear cliente rapido
  const [docType, setDocType] = useState<DocumentType>('V');
  const [docNumber, setDocNumber] = useState('');
  const [name, setName] = useState('');
  const [phonePrefix, setPhonePrefix] = useState<VePhonePrefix>('0412');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [address, setAddress] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode('search');
    setQuery('');
    setFormError(null);
    setDocType('V');
    setDocNumber('');
    setName('');
    setPhonePrefix('0412');
    setPhoneNumber('');
    setAddress('');
  }, [open]);

  useEffect(() => {
    if (!open || mode !== 'search') return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      void customersApi
        .list({ q: query, activo: '1', limite: 20, signal: controller.signal })
        .then((res) => {
          if (!controller.signal.aborted) {
            setItems(res.data.items);
          }
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          setError(err instanceof Error ? err.message : 'No se pudieron consultar los clientes.');
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, mode, query]);

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;

    const cleanDoc =
      docType === 'P'
        ? docNumber.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
        : docNumber.replace(/\D/g, '');
    const cleanName = name.trim();
    if (!cleanDoc) {
      setFormError('Ingresa el número de cédula o RIF.');
      return;
    }
    if (!cleanName) {
      setFormError('Ingresa el nombre o razón social del cliente.');
      return;
    }

    const packedPhone = packVePhone(phonePrefix, phoneNumber);
    const phoneErr = validateOptionalVePhone(packedPhone);
    if (phoneErr) {
      setFormError(phoneErr);
      return;
    }

    setSaving(true);
    setFormError(null);

    try {
      const res = await customersApi.create({
        tipo_documento: docType,
        numero_documento: cleanDoc,
        nombre: cleanName,
        telefono: packedPhone || null,
        correo: null,
        direccion: address.trim() || null,
      });
      onSelect(res.data);
      onClose();
    } catch (err) {
      setFormError(
        err instanceof ApiClientError ? err.message : 'No se pudo registrar el cliente.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mode === 'search' ? 'Seleccionar cliente · F4' : 'Registrar cliente rápido'}
      description={
        mode === 'search'
          ? 'Asocia un cliente al ticket o continúa como Consumidor final.'
          : 'El cliente quedará guardado y seleccionado automáticamente en este ticket.'
      }
      size="md"
      footer={
        mode === 'search' ? (
          <>
            <Button
              variant="secondary"
              onClick={() => {
                onSelect(null);
                onClose();
              }}
            >
              Usar Consumidor final
            </Button>
            <Button
              variant="primary"
              leftIcon={<PlusIcon size={16} />}
              onClick={() => setMode('create')}
            >
              Nuevo cliente
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={() => setMode('search')} disabled={saving}>
              Volver a buscar
            </Button>
            <Button type="submit" form="pos-quick-customer-form" variant="primary" loading={saving}>
              Guardar y seleccionar
            </Button>
          </>
        )
      }
    >
      {mode === 'search' ? (
        <div className="space-y-4">
          <InputField
            placeholder="Buscar por nombre, cédula o RIF…"
            leftAdornment={<SearchIcon size={16} />}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
            controlSize="pos"
          />

          {loading ? (
            <StateView status="loading" rows={3} />
          ) : error ? (
            <StateView status="error" description={error} />
          ) : items.length === 0 ? (
            <StateView
              status="empty"
              title="Sin clientes coincidentes"
              description="Verifica el nombre o documento, o registra uno nuevo."
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<PlusIcon size={14} />}
                  onClick={() => setMode('create')}
                >
                  Registrar cliente
                </Button>
              }
            />
          ) : (
            <ul className="divide-y divide-border-subtle rounded-[var(--radius-lg)] border border-border-subtle overflow-hidden">
              {items.map((customer) => {
                const isSelected = selectedCustomer?.id === customer.id;
                return (
                  <li key={customer.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelect(customer);
                        onClose();
                      }}
                      className={[
                        'w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer',
                        isSelected ? 'bg-selected' : 'bg-surface hover:bg-canvas',
                      ].join(' ')}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="h-9 w-9 rounded-full bg-subtle text-ink-secondary flex items-center justify-center shrink-0">
                          <UserIcon size={16} />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[14px] font-semibold text-ink-primary truncate">
                            {customer.nombre}
                          </p>
                          <p className="text-[12px] font-mono text-ink-muted tabular-nums truncate">
                            {customer.documento_completo}
                            {customer.telefono ? ` · ${formatVePhoneDisplay(customer.telefono)}` : ''}
                          </p>
                        </div>
                      </div>

                      {isSelected && (
                        <CheckIcon size={18} className="text-brand-interactive shrink-0" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : (
        <form
          id="pos-quick-customer-form"
          onSubmit={(e) => void handleCreate(e)}
          className="space-y-4"
        >
          {formError && (
            <p
              role="alert"
              className="rounded-[var(--radius-md)] border border-status-danger-border bg-status-danger-bg px-3.5 py-2.5 text-[13px] font-medium text-status-danger"
            >
              {formError}
            </p>
          )}

          <DocumentField
            docType={docType}
            docNumber={docNumber}
            onDocTypeChange={setDocType}
            onDocNumberChange={setDocNumber}
            numberLabel="Cédula o RIF"
            required
            autoFocus
          />

          <InputField
            label="Nombre o razón social"
            required
            placeholder="ej. Ana Gómez"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />

          <PhoneVeField
            prefix={phonePrefix}
            number={phoneNumber}
            onPrefixChange={setPhonePrefix}
            onNumberChange={setPhoneNumber}
            label="Teléfono (opcional)"
          />

          <InputField
            label="Dirección (opcional)"
            placeholder="Barquisimeto, Lara"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
        </form>
      )}
    </Modal>
  );
}
