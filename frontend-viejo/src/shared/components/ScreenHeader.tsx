import type { ReactNode } from 'react';

export interface ScreenSubTab {
  id: string;
  label: string;
}

export interface ScreenHeaderProps {
  title: string;
  subtitle?: string;
  variant?: 'compact' | 'hero';
  action?: ReactNode;
  subTabs?: ScreenSubTab[];
  activeSubTab?: string;
  onSelectSubTab?: (id: string) => void;
}

export function ScreenHeader({
  title,
  subtitle,
  variant = 'compact',
  action,
  subTabs,
  activeSubTab,
  onSelectSubTab,
}: ScreenHeaderProps) {
  const isHero = variant === 'hero';
  return (
    <section
      className={
        isHero
          ? 'overflow-hidden rounded-sheet border border-line-subtle bg-hero-bg text-brand-primary-fg'
          : 'rounded-lg border border-line-subtle bg-surface'
      }
    >
      <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1
            className={`text-[22px] leading-[1.25] font-bold tracking-tight ${
              isHero ? 'text-brand-primary-fg' : 'text-ink-primary'
            }`}
          >
            {title}
          </h1>
          {subtitle && (
            <p
              className={`text-[14px] leading-[1.5] ${
                isHero ? 'text-header-subtext' : 'text-ink-secondary'
              }`}
            >
              {subtitle}
            </p>
          )}
        </div>

        {action && <div className="shrink-0">{action}</div>}
      </div>

      {subTabs && subTabs.length > 0 && onSelectSubTab && (
        <nav
          aria-label="Secciones"
          className={`flex flex-wrap gap-1 border-t px-4 pt-2 ${
            isHero ? 'border-overlay-light' : 'border-line-subtle'
          }`}
        >
          {subTabs.map((tab) => {
            const isActive = tab.id === activeSubTab;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectSubTab(tab.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`min-h-[44px] cursor-pointer border-b-2 px-3.5 py-2 text-[13px] font-semibold transition-colors ${
                  isActive
                    ? isHero
                      ? 'border-brand-accent text-brand-primary-fg'
                      : 'border-brand-accent text-ink-primary'
                    : isHero
                      ? 'border-transparent text-header-subtext hover:text-brand-primary-fg'
                      : 'border-transparent text-ink-secondary hover:text-ink-primary'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      )}
    </section>
  );
}
