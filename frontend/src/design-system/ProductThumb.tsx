import { useEffect, useState } from 'react';
import { PackageIcon } from './Icons';

export interface ProductThumbProps {
  src?: string | null;
  alt: string;
  size?: 'sm' | 'md' | 'lg' | 'card';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<ProductThumbProps['size']>, string> = {
  sm: 'h-9 w-9 rounded-[var(--radius-sm)] p-1',
  md: 'h-12 w-12 rounded-[var(--radius-md)] p-1.5',
  lg: 'h-20 w-20 rounded-[var(--radius-lg)] p-2',
  card: 'h-24 w-full rounded-[var(--radius-md)] p-2',
};

/**
 * Miniatura de producto en Mostra v2:
 * Siempre usa object-contain sobre #F1F5F9 (--bg-subtle) para no recortar empaques altos.
 */
export function ProductThumb({ src, alt, size = 'md', className = '' }: ProductThumbProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  return (
    <div
      className={[
        'bg-subtle border border-border-subtle flex items-center justify-center overflow-hidden shrink-0',
        SIZE_CLASSES[size],
        className,
      ].join(' ')}
    >
      {src && !failed ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          className="h-full w-full object-contain"
          onError={() => setFailed(true)}
        />
      ) : (
        <PackageIcon size={size === 'sm' ? 16 : 20} className="text-ink-muted" />
      )}
    </div>
  );
}
