import { InputField, SelectField } from './Field';

export const DOCUMENT_TYPES = ['V', 'E', 'J', 'G', 'P'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export interface DocumentParts {
  type: DocumentType;
  number: string;
}

const DEFAULT_PLACEHOLDERS: Record<DocumentType, string> = {
  V: '18456789',
  E: '81234567',
  J: '12345678-9',
  G: '20000000-0',
  P: 'AB1234567',
};

/**
 * Limpia el número de documento según el tipo seleccionado en el <select>.
 * - Para pasaporte ('P'): permite alfanuméricos en mayúscula (A-Z, 0-9).
 * - Para V, E, J, G: solo dígitos (y opcionalmente un guion antes del dígito verificador si `allowCheckDash` es true).
 */
export function sanitizeDocumentNumber(
  type: DocumentType,
  raw: string,
  options?: { allowCheckDash?: boolean; maxLength?: number },
): string {
  const maxLength = options?.maxLength ?? 20;
  if (type === 'P') {
    return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, maxLength);
  }

  if (options?.allowCheckDash) {
    const cleaned = raw.replace(/[^\d-]/g, '');
    const firstDash = cleaned.indexOf('-');
    if (firstDash === -1) {
      return cleaned.slice(0, maxLength);
    }
    const before = cleaned.slice(0, firstDash).replace(/\D/g, '');
    const after = cleaned.slice(firstDash + 1).replace(/\D/g, '').slice(0, 1);
    return `${before}-${after}`.slice(0, maxLength);
  }

  return raw.replace(/\D/g, '').slice(0, maxLength);
}

/**
 * Separa un RIF/cédula compuesto ("J-12345678-9", "V282814330", etc.) en `{ type, number }`.
 */
export function splitDocumentString(
  raw: string | null | undefined,
  fallbackType: DocumentType = 'J',
  options?: { allowCheckDash?: boolean },
): DocumentParts {
  const trimmed = (raw ?? '').trim().toUpperCase();
  if (!trimmed) {
    return { type: fallbackType, number: '' };
  }

  const match = /^([VEJGP])[-\s]?(.*)$/.exec(trimmed);
  if (match) {
    const parsedType = match[1] as DocumentType;
    return {
      type: parsedType,
      number: sanitizeDocumentNumber(parsedType, match[2] ?? '', options),
    };
  }

  return {
    type: fallbackType,
    number: sanitizeDocumentNumber(fallbackType, trimmed, options),
  };
}

/**
 * Une `{ type, number }` en formato canónico "V-18456789" o "J-12345678-9".
 */
export function joinDocumentString(type: DocumentType, number: string): string {
  const clean = number.trim();
  if (!clean) return '';
  return `${type}-${clean}`;
}

export interface DocumentFieldProps {
  docType: DocumentType;
  docNumber: string;
  onDocTypeChange: (next: DocumentType) => void;
  onDocNumberChange: (next: string) => void;
  /** Orden de opciones del select (ej. J primero para proveedores/empresas) */
  docTypes?: readonly DocumentType[];
  typeLabel?: string;
  numberLabel?: string;
  hideLabels?: boolean;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  error?: string | null;
  hint?: string;
  /** Permite un guion único para dígito verificador de RIF (ej. 12345678-9 en comercio.rif) */
  allowCheckDash?: boolean;
  maxLength?: number;
  autoFocus?: boolean;
  controlSize?: 'md' | 'pos';
  className?: string;
}

/**
 * Campo unificado venezolano de documento/RIF:
 * `<select>` obligatorio para `tipo_documento` (`V`, `E`, `J`, `G`, `P`) junto al input de número.
 */
export function DocumentField({
  docType,
  docNumber,
  onDocTypeChange,
  onDocNumberChange,
  docTypes = DOCUMENT_TYPES,
  typeLabel = 'Tipo',
  numberLabel = 'Cédula o RIF',
  hideLabels = false,
  placeholder,
  required = false,
  disabled = false,
  error,
  hint,
  allowCheckDash = false,
  maxLength = 15,
  autoFocus = false,
  controlSize = 'md',
  className = '',
}: DocumentFieldProps) {
  const effectivePlaceholder =
    placeholder ??
    (allowCheckDash && (docType === 'J' || docType === 'G' || docType === 'V' || docType === 'E')
      ? DEFAULT_PLACEHOLDERS[docType]
      : DEFAULT_PLACEHOLDERS[docType].replace('-', ''));

  return (
    <div className={`grid grid-cols-[88px_minmax(0,1fr)] gap-2.5 items-start ${className}`}>
      <SelectField
        label={hideLabels ? undefined : typeLabel}
        aria-label={hideLabels ? typeLabel : undefined}
        value={docType}
        disabled={disabled}
        onChange={(e) => {
          const nextType = e.target.value as DocumentType;
          onDocTypeChange(nextType);
          const reSanitized = sanitizeDocumentNumber(nextType, docNumber, {
            allowCheckDash,
            maxLength,
          });
          if (reSanitized !== docNumber) {
            onDocNumberChange(reSanitized);
          }
        }}
        className={controlSize === 'pos' ? 'h-[var(--control-pos)] font-mono font-semibold' : 'font-mono font-semibold'}
      >
        {docTypes.map((code) => (
          <option key={code} value={code}>
            {code}
          </option>
        ))}
      </SelectField>

      <InputField
        label={hideLabels ? undefined : numberLabel}
        aria-label={hideLabels ? numberLabel : undefined}
        required={required}
        disabled={disabled}
        mono
        inputMode={docType === 'P' ? 'text' : 'numeric'}
        placeholder={effectivePlaceholder}
        value={docNumber}
        autoFocus={autoFocus}
        controlSize={controlSize}
        error={error}
        hint={hint}
        onChange={(e) =>
          onDocNumberChange(
            sanitizeDocumentNumber(docType, e.target.value, {
              allowCheckDash,
              maxLength,
            }),
          )
        }
      />
    </div>
  );
}
