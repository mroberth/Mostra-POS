import { InputField, SelectField } from './Field';

export const VE_PHONE_PREFIXES = ['0412', '0422', '0414', '0424', '0416', '0426'] as const;
export type VePhonePrefix = (typeof VE_PHONE_PREFIXES)[number];

export const VE_PHONE_PREFIX_META: Record<VePhonePrefix, string> = {
  '0412': '0412 · Digitel',
  '0422': '0422 · Digitel',
  '0414': '0414 · Movistar',
  '0424': '0424 · Movistar',
  '0416': '0416 · Movilnet',
  '0426': '0426 · Movilnet',
};

const PACKED_VE_PHONE_REGEX = /^(0412|0422|0414|0424|0416|0426)\d{7}$/;

export interface VePhoneParts {
  prefix: VePhonePrefix;
  number: string;
}

/**
 * Separa un teléfono venezolano ("04129298008", "0412-9298008", "+58 412-9298008")
 * en `{ prefix, number }` (7 dígitos sin separadores).
 */
export function splitVePhone(
  raw: string | null | undefined,
  fallbackPrefix: VePhonePrefix = '0412',
): VePhoneParts {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    return { prefix: fallbackPrefix, number: '' };
  }

  let compact = trimmed.replace(/[\s\-().]+/g, '');
  if (compact.startsWith('+58')) {
    compact = '0' + compact.slice(3);
  } else if (compact.length === 12 && compact.startsWith('58')) {
    compact = '0' + compact.slice(2);
  }

  const prefixCandidate = compact.slice(0, 4);
  if ((VE_PHONE_PREFIXES as readonly string[]).includes(prefixCandidate)) {
    return {
      prefix: prefixCandidate as VePhonePrefix,
      number: compact.slice(4).replace(/\D/g, '').slice(0, 7),
    };
  }

  return {
    prefix: fallbackPrefix,
    number: compact.replace(/\D/g, '').slice(0, 7),
  };
}

/**
 * Empaqueta `{ prefix, number }` en 11 dígitos sin guiones (ej. "04129298008"),
 * o devuelve `""` si el usuario dejó el campo vacío.
 */
export function packVePhone(prefix: VePhonePrefix, number: string): string {
  const digits = number.replace(/\D/g, '').slice(0, 7);
  if (!digits) return '';
  return `${prefix}${digits}`;
}

export function isValidPackedVePhone(value: string): boolean {
  return PACKED_VE_PHONE_REGEX.test(value);
}

/**
 * Devuelve `null` si está vacío o es un móvil VE válido de 11 dígitos;
 * en caso contrario devuelve el mensaje de error en español.
 */
export function validateOptionalVePhone(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  if (!PACKED_VE_PHONE_REGEX.test(trimmed)) {
    return 'Completa un número móvil venezolano válido (prefijo + 7 dígitos, ej. 04129298008).';
  }
  return null;
}

/**
 * Formato legible para tablas/tickets (`0412-9298008`), conservando `04129298008` en BD.
 */
export function formatVePhoneDisplay(packed: string | null | undefined): string {
  if (!packed) return '';
  if (PACKED_VE_PHONE_REGEX.test(packed)) {
    return `${packed.slice(0, 4)}-${packed.slice(4)}`;
  }
  return packed;
}

export interface PhoneVeFieldProps {
  prefix: VePhonePrefix;
  number: string;
  onPrefixChange: (next: VePhonePrefix) => void;
  onNumberChange: (next: string) => void;
  label?: string;
  required?: boolean;
  disabled?: boolean;
  error?: string | null;
  hint?: string;
  placeholder?: string;
  controlSize?: 'md' | 'pos';
  className?: string;
}

/**
 * Campo unificado venezolano para teléfonos móviles:
 * `<select>` de operadora/prefijo (`0412`, `0422`, `0414`, `0424`, `0416`, `0426`) + 7 dígitos.
 * Si el usuario pega un número completo (ej. `+58 414-5551234` o `04129298008`), separa el prefijo automáticamente.
 */
export function PhoneVeField({
  prefix,
  number,
  onPrefixChange,
  onNumberChange,
  label = 'Teléfono',
  required = false,
  disabled = false,
  error,
  hint,
  placeholder = '9298008',
  controlSize = 'md',
  className = '',
}: PhoneVeFieldProps) {
  const handleNumberInput = (raw: string) => {
    const cleaned = raw.replace(/[\s\-().]+/g, '');
    const normalized = cleaned.startsWith('+58')
      ? '0' + cleaned.slice(3)
      : cleaned.length === 12 && cleaned.startsWith('58')
        ? '0' + cleaned.slice(2)
        : cleaned;

    // Si pegan un número completo de 10-11 dígitos con prefijo válido, actualizar también el select
    if (normalized.length >= 10) {
      const candidatePrefix = normalized.slice(0, 4);
      if ((VE_PHONE_PREFIXES as readonly string[]).includes(candidatePrefix)) {
        onPrefixChange(candidatePrefix as VePhonePrefix);
        onNumberChange(normalized.slice(4).replace(/\D/g, '').slice(0, 7));
        return;
      }
    }

    onNumberChange(raw.replace(/\D/g, '').slice(0, 7));
  };

  return (
    <div className={`grid grid-cols-[148px_minmax(0,1fr)] gap-2.5 items-start ${className}`}>
      <SelectField
        label="Prefijo"
        value={prefix}
        disabled={disabled}
        onChange={(e) => onPrefixChange(e.target.value as VePhonePrefix)}
        className="font-mono text-[13px]"
      >
        {VE_PHONE_PREFIXES.map((p) => (
          <option key={p} value={p}>
            {VE_PHONE_PREFIX_META[p]}
          </option>
        ))}
      </SelectField>

      <InputField
        label={label}
        required={required}
        disabled={disabled}
        mono
        inputMode="numeric"
        maxLength={15}
        placeholder={placeholder}
        value={number}
        controlSize={controlSize}
        error={error}
        hint={hint}
        onChange={(e) => handleNumberInput(e.target.value)}
      />
    </div>
  );
}
