import { useState, type FormEvent } from 'react';
import {
  Button,
  CheckIcon,
  EditIcon,
  InputField,
  Modal,
  PlusIcon,
  SelectField,
  StatusBadge,
  useToast,
} from '../../design-system';
import { ApiClientError } from '../../shared/api/client';
import {
  settingsApi,
  type TerminalItem,
  type WarehouseItem,
} from '../../shared/api/settingsApi';
import {
  getStationConfig,
  saveStationConfig,
  type StationConfig,
  type StationPrinterMode,
} from '../../shared/config/stationConfig';

const PRINTER_MODE_LABELS: Record<StationPrinterMode, string> = {
  agente_escpos: 'Térmica ESC/POS',
  agente_fiscal: 'Fiscal (TFHKA)',
  ninguno: 'Sin impresora física',
};

export interface TerminalesSectionProps {
  terminals: TerminalItem[];
  warehouses: WarehouseItem[];
  onChanged: () => Promise<void> | void;
}

/**
 * Gestión multi-caja:
 * - Administra terminales (CAJA-01, CAJA-02, ...) en BD.
 * - Permite asignar qué terminal y qué URL local de print-agent usa este equipo (localStorage).
 */
export function TerminalesSection({
  terminals,
  warehouses,
  onChanged,
}: TerminalesSectionProps) {
  const { notify } = useToast();
  const [station, setStation] = useState<StationConfig>(() => getStationConfig());
  const [localAgentUrl, setLocalAgentUrl] = useState(station.printAgentUrl);
  const [localPrinterMode, setLocalPrinterMode] = useState<StationPrinterMode>(station.printerMode);
  const [checkingAgent, setCheckingAgent] = useState(false);

  // Modal crear / editar terminal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TerminalItem | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [printerMode, setPrinterMode] = useState<StationPrinterMode>('agente_escpos');
  const [agentUrl, setAgentUrl] = useState('http://127.0.0.1:9100');
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const openCreateModal = () => {
    setEditing(null);
    const nextNum = String(terminals.length + 1).padStart(2, '0');
    setCode(`CAJA-${nextNum}`);
    setName(`Caja ${terminals.length + 1}`);
    const defaultWh = warehouses.find((w) => w.por_defecto) ?? warehouses[0];
    setWarehouseId(defaultWh ? String(defaultWh.id) : '');
    setPrinterMode('agente_escpos');
    setAgentUrl('http://127.0.0.1:9100');
    setActive(true);
    setModalOpen(true);
  };

  const openEditModal = (terminal: TerminalItem) => {
    setEditing(terminal);
    setCode(terminal.codigo);
    setName(terminal.nombre);
    setWarehouseId(terminal.almacen_por_defecto_id ? String(terminal.almacen_por_defecto_id) : '');
    setPrinterMode(terminal.modo_impresora);
    setAgentUrl(terminal.url_agente_impresora ?? '');
    setActive(terminal.activo);
    setModalOpen(true);
  };

  const handleUseOnThisDevice = (terminal: TerminalItem) => {
    const next = saveStationConfig({
      terminalCode: terminal.codigo,
      printerMode: terminal.modo_impresora,
      printAgentUrl: terminal.url_agente_impresora || 'http://127.0.0.1:9100',
    });
    setStation(next);
    setLocalAgentUrl(next.printAgentUrl);
    setLocalPrinterMode(next.printerMode);
    notify({
      variant: 'success',
      title: `Este equipo ahora es ${terminal.codigo}`,
      description: 'Las ventas, turnos y tickets en espera de este navegador usarán esta caja.',
    });
  };

  const handleSaveLocalPrinter = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = localAgentUrl.trim();
    if (trimmed && !/^https?:\/\//i.test(trimmed)) {
      notify({
        variant: 'error',
        title: 'URL inválida',
        description: 'Debe iniciar con http:// o https:// (ej. http://127.0.0.1:9100).',
      });
      return;
    }
    const next = saveStationConfig({
      printAgentUrl: trimmed || 'http://127.0.0.1:9100',
      printerMode: localPrinterMode,
    });
    setStation(next);
    setLocalAgentUrl(next.printAgentUrl);
    notify({
      variant: 'success',
      title: 'Impresora de este equipo actualizada',
    });
  };

  const handleCheckLocalAgent = async () => {
    const target = localAgentUrl.trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(target)) {
      notify({ variant: 'error', title: 'URL de impresora inválida' });
      return;
    }
    setCheckingAgent(true);
    try {
      const res = await fetch(`${target}/health`, { signal: AbortSignal.timeout(2500) });
      notify({
        variant: res.ok ? 'success' : 'warning',
        title: res.ok ? 'Agente de impresión en línea' : `Sin respuesta (HTTP ${res.status})`,
      });
    } catch {
      notify({
        variant: 'warning',
        title: 'No se detectó el agente local',
        description: 'Verifica que print-agent esté ejecutándose en esa dirección.',
      });
    } finally {
      setCheckingAgent(false);
    }
  };

  const handleSaveTerminal = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const cleanCode = code.trim().toUpperCase();
    const cleanName = name.trim();
    const cleanUrl = agentUrl.trim();

    if (!editing && !/^[A-Z0-9_-]{2,30}$/.test(cleanCode)) {
      notify({
        variant: 'error',
        title: 'Código inválido',
        description: 'Usa entre 2 y 30 caracteres: mayúsculas, números, guion o guion bajo.',
      });
      return;
    }
    if (!cleanName) {
      notify({ variant: 'error', title: 'Indica el nombre de la caja' });
      return;
    }
    if (cleanUrl && !/^https?:\/\//i.test(cleanUrl)) {
      notify({
        variant: 'error',
        title: 'URL inválida',
        description: 'Usa http:// o https:// (ej. http://127.0.0.1:9100).',
      });
      return;
    }

    setSaving(true);
    try {
      const payload = {
        nombre: cleanName,
        almacen_por_defecto_id: warehouseId ? Number(warehouseId) : null,
        modo_impresora: printerMode,
        url_agente_impresora: cleanUrl || null,
        activo: active,
      };
      if (editing) {
        await settingsApi.updateTerminal(editing.id, payload);
        if (editing.codigo === station.terminalCode) {
          const next = saveStationConfig({
            printerMode,
            printAgentUrl: cleanUrl || 'http://127.0.0.1:9100',
          });
          setStation(next);
          setLocalAgentUrl(next.printAgentUrl);
          setLocalPrinterMode(next.printerMode);
        }
        notify({ variant: 'success', title: `Caja ${editing.codigo} actualizada` });
      } else {
        await settingsApi.createTerminal({ codigo: cleanCode, ...payload });
        notify({ variant: 'success', title: `Caja ${cleanCode} creada` });
      }
      setModalOpen(false);
      await onChanged();
    } catch (err) {
      notify({
        variant: 'error',
        title: 'No se pudo guardar la caja',
        description: err instanceof ApiClientError ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setSaving(false);
    }
  };

  const warehouseName = (id: number | null) =>
    warehouses.find((w) => w.id === id)?.nombre ?? 'Principal';

  return (
    <section className="rounded-[var(--radius-xl)] border border-border-subtle bg-surface overflow-hidden">
      <div className="px-6 py-4 border-b border-border-subtle flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-bold text-ink-primary">Cajas y terminales (Multi-caja)</h2>
          <p className="text-[13px] text-ink-secondary">
            Asigna un código único por equipo para abrir turnos y cobrar en paralelo en la misma red.
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<PlusIcon size={14} />}
          onClick={openCreateModal}
        >
          Nueva caja
        </Button>
      </div>

      {/* Estación actual de este navegador */}
      <form
        onSubmit={(e) => void handleSaveLocalPrinter(e)}
        className="px-6 py-4 bg-canvas border-b border-border-subtle space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] text-ink-secondary">
            Este equipo está asignado a:{' '}
            <StatusBadge variant="brand" mono>
              {station.terminalCode}
            </StatusBadge>
          </p>
          <span className="text-[12px] text-ink-muted">
            Guardado en este navegador (no afecta a las demás cajas)
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-[1fr_200px_auto_auto] gap-2.5 items-end">
          <InputField
            label="URL del agente de impresión local"
            mono
            value={localAgentUrl}
            onChange={(e) => setLocalAgentUrl(e.target.value)}
            placeholder="http://127.0.0.1:9100"
          />
          <SelectField
            label="Modo de impresora"
            value={localPrinterMode}
            onChange={(e) => setLocalPrinterMode(e.target.value as StationPrinterMode)}
          >
            <option value="agente_escpos">Térmica ESC/POS</option>
            <option value="agente_fiscal">Fiscal (TFHKA)</option>
            <option value="ninguno">Sin impresora (solo PDF)</option>
          </SelectField>
          <Button
            type="button"
            variant="secondary"
            loading={checkingAgent}
            onClick={() => void handleCheckLocalAgent()}
          >
            Probar
          </Button>
          <Button type="submit" variant="primary">
            Aplicar aquí
          </Button>
        </div>
      </form>

      {/* Lista de terminales registradas */}
      <ul className="divide-y divide-border-subtle">
        {terminals.map((t) => {
          const isCurrent = t.codigo === station.terminalCode;
          return (
            <li
              key={t.id}
              className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[13px] font-bold text-ink-primary">
                    {t.codigo}
                  </span>
                  <span className="text-[14px] font-semibold text-ink-primary">{t.nombre}</span>
                  {isCurrent && (
                    <StatusBadge variant="success" dot>
                      Este equipo
                    </StatusBadge>
                  )}
                  {!t.activo && <StatusBadge variant="danger">Inactiva</StatusBadge>}
                </div>
                <p className="text-[12px] text-ink-muted font-mono tabular-nums">
                  Depósito: {warehouseName(t.almacen_por_defecto_id)} ·{' '}
                  {PRINTER_MODE_LABELS[t.modo_impresora]}
                  {t.url_agente_impresora ? ` · ${t.url_agente_impresora}` : ''}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {t.activo && !isCurrent && (
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<CheckIcon size={14} />}
                    onClick={() => handleUseOnThisDevice(t)}
                  >
                    Usar en este equipo
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<EditIcon size={14} />}
                  onClick={() => openEditModal(t)}
                >
                  Editar
                </Button>
              </div>
            </li>
          );
        })}
      </ul>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Editar ${editing.codigo}` : 'Nueva caja / terminal'}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" form="terminal-form" variant="primary" loading={saving}>
              {editing ? 'Guardar cambios' : 'Crear caja'}
            </Button>
          </>
        }
      >
        <form
          id="terminal-form"
          onSubmit={(e) => void handleSaveTerminal(e)}
          className="space-y-3.5"
        >
          <InputField
            label="Código"
            required
            mono
            disabled={Boolean(editing)}
            placeholder="ej. CAJA-02"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
          <InputField
            label="Nombre visible"
            required
            placeholder="ej. Caja Pasillo 2"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <SelectField
            label="Depósito / Almacén por defecto"
            value={warehouseId}
            onChange={(e) => setWarehouseId(e.target.value)}
          >
            {warehouses.map((w) => (
              <option key={w.id} value={String(w.id)}>
                {w.nombre} ({w.codigo})
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Modo de impresora"
            value={printerMode}
            onChange={(e) => setPrinterMode(e.target.value as StationPrinterMode)}
          >
            <option value="agente_escpos">Térmica ESC/POS (80 mm / 58 mm)</option>
            <option value="agente_fiscal">Fiscal (TFHKA / Bixolon)</option>
            <option value="ninguno">Sin impresora (solo PDF)</option>
          </SelectField>
          <InputField
            label="URL del agente de impresión (opcional)"
            mono
            placeholder="http://127.0.0.1:9100"
            value={agentUrl}
            onChange={(e) => setAgentUrl(e.target.value)}
          />
          <label className="inline-flex items-center gap-2 text-[13px] cursor-pointer">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
            />
            <span>Caja activa</span>
          </label>
        </form>
      </Modal>
    </section>
  );
}
