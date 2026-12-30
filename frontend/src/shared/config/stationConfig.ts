export type StationPrinterMode = 'ninguno' | 'agente_escpos' | 'agente_fiscal';

export interface StationConfig {
  terminalCode: string;
  printAgentUrl: string;
  printerMode: StationPrinterMode;
}

export const STATION_STORAGE_KEY = 'mostra_station_config';
export const STATION_CHANGED_EVENT = 'mostra:station-changed';
export const FALLBACK_TERMINAL_CODE = 'CAJA-01';
export const FALLBACK_PRINT_AGENT_URL =
  import.meta.env.VITE_PRINT_AGENT_URL?.trim().replace(/\/+$/, '') || 'http://127.0.0.1:9100';

function normalizeTerminalCode(raw: string | null | undefined): string {
  const clean = (raw ?? '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  return clean.length >= 2 && clean.length <= 30 ? clean : FALLBACK_TERMINAL_CODE;
}

function normalizeAgentUrl(raw: string | null | undefined): string {
  const clean = (raw ?? '').trim().replace(/\/+$/, '');
  if (!clean) return FALLBACK_PRINT_AGENT_URL;
  return clean.startsWith('http://') || clean.startsWith('https://')
    ? clean
    : FALLBACK_PRINT_AGENT_URL;
}

function normalizePrinterMode(raw: string | null | undefined): StationPrinterMode {
  if (raw === 'ninguno' || raw === 'agente_escpos' || raw === 'agente_fiscal') {
    return raw;
  }
  return 'agente_escpos';
}

export function getStationConfig(): StationConfig {
  const defaults: StationConfig = {
    terminalCode: FALLBACK_TERMINAL_CODE,
    printAgentUrl: FALLBACK_PRINT_AGENT_URL,
    printerMode: 'agente_escpos',
  };

  if (typeof window === 'undefined') {
    return defaults;
  }

  try {
    const raw = window.localStorage.getItem(STATION_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<StationConfig>;
    return {
      terminalCode: normalizeTerminalCode(parsed.terminalCode),
      printAgentUrl: normalizeAgentUrl(parsed.printAgentUrl),
      printerMode: normalizePrinterMode(parsed.printerMode),
    };
  } catch {
    return defaults;
  }
}

export function saveStationConfig(patch: Partial<StationConfig>): StationConfig {
  const current = getStationConfig();
  const next: StationConfig = {
    terminalCode:
      patch.terminalCode !== undefined
        ? normalizeTerminalCode(patch.terminalCode)
        : current.terminalCode,
    printAgentUrl:
      patch.printAgentUrl !== undefined
        ? normalizeAgentUrl(patch.printAgentUrl)
        : current.printAgentUrl,
    printerMode:
      patch.printerMode !== undefined
        ? normalizePrinterMode(patch.printerMode)
        : current.printerMode,
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STATION_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignorar límite de almacenamiento en modo privado
    }
    window.dispatchEvent(new CustomEvent<StationConfig>(STATION_CHANGED_EVENT, { detail: next }));
  }

  return next;
}

export function getStationTerminalCode(): string {
  return getStationConfig().terminalCode;
}

export function getStationPrintAgentUrl(): string {
  return getStationConfig().printAgentUrl;
}

export function getStationPrinterMode(): StationPrinterMode {
  return getStationConfig().printerMode;
}
