import { useEffect, useState } from 'react';

export function getStoreInitials(name: string | null | undefined): string {
  const clean = (name ?? '').trim();
  if (!clean) {
    return 'MC';
  }
  const words = clean
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0 && !['de', 'del', 'la', 'las', 'el', 'los', 'y', 'c', 'a', 'ca', 'sa'].includes(w.toLowerCase()));
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  const first = words[0] ?? clean;
  return first.slice(0, 2).toUpperCase();
}

export interface StoreMarkProps {
  name: string;
  logoUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
  tone?: 'mint' | 'navy';
  className?: string;
}

const SIZE_MAP = {
  sm: 'h-8 w-8 rounded-[var(--radius-md)] text-[12px]',
  md: 'h-10 w-10 rounded-[var(--radius-md)] text-[14px]',
  lg: 'h-11 w-11 rounded-[var(--radius-lg)] text-[15px]',
};

/**
 * Identidad de marca blanca del comercio configurado:
 * muestra el logo real del comercio (object-contain) o un monograma automatico con sus iniciales.
 */
export function StoreMark({
  name,
  logoUrl = null,
  size = 'md',
  tone = 'navy',
  className = '',
}: StoreMarkProps) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [logoUrl]);

  const initials = getStoreInitials(name);

  if (logoUrl && !imgError) {
    return (
      <div
        className={[
          'shrink-0 overflow-hidden border border-border-subtle bg-surface flex items-center justify-center p-1',
          SIZE_MAP[size],
          className,
        ].join(' ')}
      >
        <img
          src={logoUrl}
          alt={`Logo de ${name}`}
          className="h-full w-full object-contain"
          onError={() => setImgError(true)}
        />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={[
        'shrink-0 flex items-center justify-center font-bold tracking-tight select-none',
        tone === 'mint'
          ? 'bg-brand-accent text-brand-accent-fg'
          : 'bg-brand-primary text-brand-primary-fg',
        SIZE_MAP[size],
        className,
      ].join(' ')}
    >
      {initials}
    </div>
  );
}

/**
 * Badge discreto del software Mostra (marca blanca real).
 */
export function MostraSoftwareBadge({
  compact = false,
  className = '',
}: {
  compact?: boolean;
  className?: string;
}) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface px-3 py-1 text-[12px] font-medium text-ink-secondary',
        className,
      ].join(' ')}
    >
      <span className="h-2 w-2 rounded-full bg-brand-accent shrink-0" />
      <span>{compact ? 'Mostra' : 'Mostra · Punto de venta'}</span>
    </span>
  );
}

/**
 * Firma discreta DMR Stack permitida solo en Login, Asistente inicial y Acerca de / Diagnostico.
 */
export function DmrAttribution({
  suffix,
  prefix,
  className = '',
}: {
  prefix?: string;
  suffix?: string;
  className?: string;
}) {
  return (
    <p className={`text-[12px] font-medium text-ink-muted ${className}`}>
      {prefix && <span>{prefix} · </span>}
      <span>Desarrollado por DMR Stack</span>
      {suffix && <span> · {suffix}</span>}
    </p>
  );
}
