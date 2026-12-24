import type { ReactNode } from 'react';
import { SearchIcon } from './Icons';

export interface SearchFilterBarProps {
  searchValue: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  filters?: ReactNode;
  action?: ReactNode;
}

export function SearchFilterBar({
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Buscar...',
  filters,
  action,
}: SearchFilterBarProps) {
  return (
    <div className="flex flex-col gap-3 border-b border-line-subtle bg-surface p-4 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1 sm:max-w-md">
          <SearchIcon
            size={16}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted"
          />
          <input
            type="search"
            value={searchValue}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="min-h-[40px] w-full rounded-md border border-line-strong bg-surface py-2 pr-3 pl-9 text-[14px] text-ink-primary placeholder:text-ink-muted transition-colors focus:border-line-focus"
          />
        </div>

        {filters && <div className="flex flex-wrap items-center gap-2.5">{filters}</div>}
      </div>

      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
