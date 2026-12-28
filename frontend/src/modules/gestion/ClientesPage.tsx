import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Button,
  DataCard,
  DataTable,
  InputField,
  Modal,
  PlusIcon,
  SearchIcon,
  SelectField,
  StatusBadge,
  useToast,
  type DataTableColumn,
} from '../../design-system';
import { ApiClientError } from '../../shared/api/client';
import {
  customersApi,
  type CustomerItem,
  type DocumentType,
} from '../../shared/api/customersApi';
import { formatUSD } from '../../shared/utils/money';
import { GestionLayout } from './GestionLayout';

interface CustomerFormState {
  id: number | null;
  tipo_documento: DocumentType;
  numero_documento: string;
  nombre: string;
  telefono: string;
  correo: string;
  direccion: string;
  limite_credito_usd: string;
  dias_credito: string;
  activo: boolean;
}

const EMPTY_FORM: CustomerFormState = {
  id: null,
  tipo_documento: 'V',
  numero_documento: '',
  nombre: '',
  telefono: '',
  correo: '',
  direccion: '',
  limite_credito_usd: '0.00',
  dias_credito: '0',
  activo: true,
};

export function ClientesPage() {
  const { notify } = useToast();
  const [items, setItems] = useState<CustomerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<CustomerFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await customersApi.list({ q: search, limite: 100 });
      setItems(res.data.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar los clientes.');
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    const t = window.setTimeout(() => void loadCustomers(), 200);
    return () => window.clearTimeout(t);
  }, [loadCustomers]);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (c: CustomerItem) => {
    setForm({
      id: c.id,
      tipo_documento: c.tipo_documento,
      numero_documento: c.numero_documento,
      nombre: c.nombre,
      telefono: c.telefono ?? '',
      correo: c.correo ?? '',
      direccion: c.direccion ?? '',
      limite_credito_usd: c.limite_credito_usd ?? '0.00',
      dias_credito: String(c.dias_credito ?? 0),
      activo: c.activo,
    });
    setModalOpen(true);
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (!form.numero_documento.trim() || !form.nombre.trim()) {
      notify({ variant: 'error', title: 'Cédula/RIF y nombre son obligatorios' });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        tipo_documento: form.tipo_documento,
        numero_documento: form.numero_documento.replace(/\D/g, ''),
        nombre: form.nombre.trim(),
        telefono: form.telefono.trim() || null,
        correo: form.correo.trim() || null,
        direccion: form.direccion.trim() || null,
        limite_credito_usd: form.limite_credito_usd || '0.00',
        dias_credito: Number(form.dias_credito || 0),
        activo: form.activo,
      };
      if (form.id) {
        await customersApi.update(form.id, payload);
      } else {
        await customersApi.create(payload);
      }
      setModalOpen(false);
      notify({
        variant: 'success',
        title: form.id ? 'Cliente actualizado' : 'Cliente registrado',
      });
      void loadCustomers();
    } catch (err) {
      notify({
        variant: 'error',
        title: 'No se pudo guardar el cliente',
        description: err instanceof ApiClientError ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setSaving(false);
    }
  };

  const columns: DataTableColumn<CustomerItem>[] = [
    {
      key: 'nombre',
      header: 'Cliente',
      render: (row) => <span className="font-semibold text-ink-primary">{row.nombre}</span>,
    },
    {
      key: 'doc',
      header: 'C.I. / RIF',
      render: (row) => (
        <span className="font-mono text-[13px] text-ink-secondary">{row.documento_completo}</span>
      ),
    },
    {
      key: 'tel',
      header: 'Teléfono',
      render: (row) => (
        <span className="font-mono text-[13px] text-ink-secondary">{row.telefono || '—'}</span>
      ),
    },
    {
      key: 'credito',
      header: 'Límite crédito',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-[13px] text-ink-primary tabular-nums">
          {formatUSD(row.limite_credito_usd ?? '0')}
        </span>
      ),
    },
    {
      key: 'estado',
      header: 'Estado',
      align: 'center',
      render: (row) => (
        <StatusBadge variant={row.activo ? 'success' : 'neutral'}>
          {row.activo ? 'Activo' : 'Inactivo'}
        </StatusBadge>
      ),
    },
    {
      key: 'accion',
      header: 'Acción',
      align: 'right',
      render: (row) => (
        <Button variant="secondary" size="sm" onClick={() => openEdit(row)}>
          Editar
        </Button>
      ),
    },
  ];

  return (
    <GestionLayout title="Clientes" subtitle="Directorio de compradores y límites de crédito">
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="w-full sm:w-[290px]">
            <InputField
              placeholder="Buscar por nombre, cédula o RIF…"
              leftAdornment={<SearchIcon size={16} />}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Button variant="primary" leftIcon={<PlusIcon size={16} />} onClick={openCreate}>
            Nuevo cliente
          </Button>
        </div>

        <DataTable
          columns={columns}
          rows={items}
          rowKey={(r) => r.id}
          loading={loading}
          error={error}
          onRetry={() => void loadCustomers()}
          emptyTitle="Sin clientes registrados"
          renderMobileCard={(row) => (
            <DataCard
              title={row.nombre}
              subtitle={`${row.documento_completo}${row.telefono ? ` · ${row.telefono}` : ''}`}
              badge={{
                label: row.activo ? 'Activo' : 'Inactivo',
                variant: row.activo ? 'success' : 'neutral',
              }}
              facts={[
                { label: 'Límite crédito', value: formatUSD(row.limite_credito_usd ?? '0'), mono: true },
                { label: 'Plazo', value: `${row.dias_credito ?? 0} días` },
              ]}
              actions={
                <Button variant="secondary" size="sm" onClick={() => openEdit(row)}>
                  Editar
                </Button>
              }
            />
          )}
        />
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={form.id ? 'Editar cliente' : 'Nuevo cliente'}
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" form="cust-form" variant="primary" loading={saving}>
              Guardar cliente
            </Button>
          </>
        }
      >
        <form id="cust-form" onSubmit={(e) => void handleSave(e)} className="space-y-4">
          <div className="grid grid-cols-[90px_1fr] gap-3">
            <SelectField
              label="Tipo"
              value={form.tipo_documento}
              onChange={(e) =>
                setForm((p) => ({ ...p, tipo_documento: e.target.value as DocumentType }))
              }
            >
              <option value="V">V</option>
              <option value="E">E</option>
              <option value="J">J</option>
              <option value="G">G</option>
              <option value="P">P</option>
            </SelectField>
            <InputField
              label="Cédula o RIF"
              required
              mono
              value={form.numero_documento}
              onChange={(e) => setForm((p) => ({ ...p, numero_documento: e.target.value }))}
            />
          </div>
          <InputField
            label="Nombre o razón social"
            required
            value={form.nombre}
            onChange={(e) => setForm((p) => ({ ...p, nombre: e.target.value }))}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <InputField
              label="Teléfono"
              mono
              value={form.telefono}
              onChange={(e) => setForm((p) => ({ ...p, telefono: e.target.value }))}
            />
            <InputField
              label="Correo"
              type="email"
              value={form.correo}
              onChange={(e) => setForm((p) => ({ ...p, correo: e.target.value }))}
            />
          </div>
          <InputField
            label="Dirección"
            value={form.direccion}
            onChange={(e) => setForm((p) => ({ ...p, direccion: e.target.value }))}
          />
          <div className="grid grid-cols-2 gap-3">
            <InputField
              label="Límite de crédito USD"
              mono
              inputMode="decimal"
              value={form.limite_credito_usd}
              onChange={(e) => setForm((p) => ({ ...p, limite_credito_usd: e.target.value }))}
            />
            <InputField
              label="Días de crédito"
              mono
              inputMode="numeric"
              value={form.dias_credito}
              onChange={(e) => setForm((p) => ({ ...p, dias_credito: e.target.value }))}
            />
          </div>
        </form>
      </Modal>
    </GestionLayout>
  );
}
