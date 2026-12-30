import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  CheckIcon,
  ChevronDownIcon,
  CompassIcon,
  SearchIcon,
  XIcon,
} from '../../design-system';
import {
  FAQ_CATEGORY_LABELS,
  HELP_SCREEN_GUIDES,
  HELP_SHORTCUTS,
  filterByRole,
  searchFaqs,
  searchGlossary,
} from './catalog';
import { useHelp } from './HelpContext';
import type { HelpFaqCategory, HelpTabId } from './types';

const TABS: Array<{ id: HelpTabId; label: string }> = [
  { id: 'screen', label: 'Esta pantalla' },
  { id: 'faq', label: 'Preguntas' },
  { id: 'glossary', label: 'Glosario' },
  { id: 'shortcuts', label: 'Atajos' },
];

export function HelpDrawer() {
  const {
    isOpen,
    activeTab,
    setActiveTab,
    role,
    currentScreenId,
    seenTours,
    closeHelp,
    searchSeed,
    clearSearchSeed,
    startTour,
    launchFaqAction,
  } = useHelp();

  const [faqQuery, setFaqQuery] = useState('');
  const [faqCategory, setFaqCategory] = useState<HelpFaqCategory | 'all'>('all');
  const [expandedFaqId, setExpandedFaqId] = useState<string | null>(null);
  const [glossaryQuery, setGlossaryQuery] = useState('');

  const faqInputRef = useRef<HTMLInputElement | null>(null);
  const glossaryInputRef = useRef<HTMLInputElement | null>(null);

  const guide = HELP_SCREEN_GUIDES[currentScreenId];
  const hasTour = guide.tourSteps.length > 0;
  const tourAlreadySeen = seenTours.includes(currentScreenId);

  // Sincronizar semilla de búsqueda cuando un HelpTip abre el panel en una pestaña concreta
  useEffect(() => {
    if (!isOpen || !searchSeed) return;
    if (activeTab === 'glossary') {
      setGlossaryQuery(searchSeed);
    } else if (activeTab === 'faq') {
      setFaqQuery(searchSeed);
    }
    clearSearchSeed();
  }, [activeTab, clearSearchSeed, isOpen, searchSeed]);

  // Enfocar buscador al cambiar a Preguntas o Glosario
  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      if (activeTab === 'faq') {
        faqInputRef.current?.focus();
      } else if (activeTab === 'glossary') {
        glossaryInputRef.current?.focus();
      }
    }, 80);
    return () => window.clearTimeout(timer);
  }, [activeTab, isOpen]);

  const availableCategories = useMemo<Array<HelpFaqCategory | 'all'>>(() => {
    const base: Array<HelpFaqCategory | 'all'> = ['all', 'cobrar', 'cuadre', 'inventario', 'creditos', 'sistema'];
    if (role === 'cajero') {
      return ['all', 'cobrar', 'inventario', 'sistema'];
    }
    if (role === 'soporte') {
      return ['all', 'sistema'];
    }
    return base;
  }, [role]);

  const filteredFaqs = useMemo(
    () => searchFaqs(faqQuery, role, faqCategory),
    [faqCategory, faqQuery, role],
  );

  const filteredGlossary = useMemo(
    () => searchGlossary(glossaryQuery, role),
    [glossaryQuery, role],
  );

  const shortcuts = useMemo(
    () => filterByRole(HELP_SHORTCUTS, role),
    [role],
  );

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      style={{ backgroundColor: 'var(--overlay)' }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          closeHelp();
        }
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Ayuda de Mostra"
        className="h-full w-full max-w-[440px] bg-surface border-l border-border-subtle shadow-[var(--shadow-modal)] flex flex-col"
      >
        {/* Cabecera limpia y compacta */}
        <header className="px-5 pt-4 pb-3 border-b border-border-subtle flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-[18px] font-bold tracking-[-0.01em] text-ink-primary leading-tight">
              Ayuda
            </h2>
            <p className="mt-0.5 text-[12px] text-ink-muted truncate">{guide.title}</p>
          </div>

          <button
            type="button"
            onClick={closeHelp}
            aria-label="Cerrar ayuda"
            className="h-8 px-2 rounded-[var(--radius-sm)] border border-border-subtle bg-surface text-[12px] font-mono font-semibold text-ink-secondary hover:bg-subtle hover:text-ink-primary inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            <XIcon size={14} />
            <span>Esc</span>
          </button>
        </header>

        {/* Sub-tabs subrayadas (patrón DMR Stack) */}
        <nav
          aria-label="Secciones de ayuda"
          className="px-5 border-b border-border-subtle flex items-center gap-4 overflow-x-auto shrink-0"
        >
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={[
                  'py-2.5 text-[13px] font-semibold whitespace-nowrap border-b-2 transition-colors cursor-pointer shrink-0',
                  active
                    ? 'border-brand-interactive text-brand-interactive'
                    : 'border-transparent text-ink-secondary hover:text-ink-primary',
                ].join(' ')}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Cuerpo scrollable */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5">
          {activeTab === 'screen' && (
            <div className="space-y-6">
              <div>
                <h3 className="text-[15px] font-bold text-ink-primary">{guide.title}</h3>
                <p className="mt-1.5 text-[13px] leading-relaxed text-ink-secondary">
                  {guide.summary}
                </p>
              </div>

              {hasTour && (
                <div className="space-y-2">
                  <Button
                    variant="primary"
                    size="md"
                    fullWidth
                    leftIcon={<CompassIcon size={16} />}
                    onClick={() => startTour(currentScreenId)}
                  >
                    {tourAlreadySeen ? 'Repetir recorrido guiado' : 'Iniciar recorrido guiado'}
                  </Button>
                  {tourAlreadySeen && (
                    <p className="flex items-center justify-center gap-1.5 text-[12px] text-ink-muted">
                      <CheckIcon size={14} className="text-status-success" />
                      <span>Ya completaste el recorrido de esta pantalla.</span>
                    </p>
                  )}
                </div>
              )}

              <div>
                <h4 className="text-[13px] font-semibold text-ink-primary pb-2 border-b border-border-subtle">
                  Cómo usar esta pantalla
                </h4>
                <ol className="divide-y divide-border-subtle">
                  {guide.steps.map((step, idx) => (
                    <li key={idx} className="py-3 flex items-start gap-3">
                      <span className="h-5 w-5 rounded-full bg-subtle border border-border-subtle text-[11px] font-mono font-bold text-ink-secondary inline-flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                        {idx + 1}
                      </span>
                      <span className="text-[13px] leading-relaxed text-ink-secondary">{step}</span>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="pt-2 border-t border-border-subtle flex items-center justify-between gap-3">
                <span className="text-[12px] text-ink-muted">¿Buscas algo específico?</span>
                <button
                  type="button"
                  onClick={() => setActiveTab('faq')}
                  className="text-[13px] font-semibold text-brand-interactive hover:text-brand-interactive-hover cursor-pointer"
                >
                  Buscar preguntas
                </button>
              </div>
            </div>
          )}

          {activeTab === 'faq' && (
            <div className="space-y-4">
              <div className="h-10 rounded-[var(--radius-md)] border border-border-strong bg-surface px-3 flex items-center gap-2 focus-within:border-border-focus focus-within:shadow-[var(--focus-ring)]">
                <SearchIcon size={16} className="text-ink-muted shrink-0" />
                <input
                  ref={faqInputRef}
                  type="text"
                  placeholder="Ej. vuelto, fiado, tasa BCV, IGTF…"
                  value={faqQuery}
                  onChange={(e) => setFaqQuery(e.target.value)}
                  className="w-full bg-transparent text-[13px] text-ink-primary placeholder:text-ink-muted focus:outline-none"
                />
                {faqQuery && (
                  <button
                    type="button"
                    aria-label="Limpiar búsqueda"
                    onClick={() => setFaqQuery('')}
                    className="text-ink-muted hover:text-ink-primary cursor-pointer"
                  >
                    <XIcon size={14} />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {availableCategories.map((cat) => {
                  const active = faqCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setFaqCategory(cat)}
                      className={[
                        'h-7 px-3 rounded-full text-[12px] font-semibold whitespace-nowrap border transition-colors cursor-pointer shrink-0',
                        active
                          ? 'bg-brand-primary text-brand-primary-fg border-transparent'
                          : 'bg-canvas text-ink-secondary border-border-subtle hover:border-border-strong hover:text-ink-primary',
                      ].join(' ')}
                    >
                      {FAQ_CATEGORY_LABELS[cat]}
                    </button>
                  );
                })}
              </div>

              {filteredFaqs.length === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <p className="text-[14px] font-semibold text-ink-primary">
                    No encontramos respuestas para esa búsqueda
                  </p>
                  <p className="text-[12px] text-ink-muted">
                    Prueba con palabras simples como vuelto, BCV, crédito o existencia.
                  </p>
                </div>
              ) : (
                <ul className="border-t border-border-subtle divide-y divide-border-subtle">
                  {filteredFaqs.map((faq) => {
                    const expanded = expandedFaqId === faq.id;
                    const canShowInScreen =
                      Boolean(faq.screenId) &&
                      (faq.screenId === currentScreenId || Boolean(faq.navigateTo));

                    return (
                      <li key={faq.id} className="py-1">
                        <button
                          type="button"
                          onClick={() => setExpandedFaqId(expanded ? null : faq.id)}
                          aria-expanded={expanded}
                          className="w-full py-2.5 flex items-start justify-between gap-3 text-left cursor-pointer group"
                        >
                          <span className="text-[13px] font-semibold text-ink-primary group-hover:text-brand-interactive transition-colors leading-snug">
                            {faq.question}
                          </span>
                          <ChevronDownIcon
                            size={16}
                            className={[
                              'shrink-0 mt-0.5 text-ink-muted transition-transform duration-150',
                              expanded ? 'rotate-180 text-brand-interactive' : '',
                            ].join(' ')}
                          />
                        </button>

                        {expanded && (
                          <div className="pb-3 pr-2 space-y-3">
                            <p className="text-[13px] leading-relaxed text-ink-secondary">
                              {faq.answer}
                            </p>

                            {faq.steps && faq.steps.length > 0 && (
                              <ol className="space-y-1.5 pl-4 list-decimal text-[12px] leading-relaxed text-ink-secondary">
                                {faq.steps.map((step, idx) => (
                                  <li key={idx}>{step}</li>
                                ))}
                              </ol>
                            )}

                            {faq.example && (
                              <p className="rounded-[var(--radius-md)] border border-border-subtle bg-canvas px-3 py-2 text-[12px] font-mono text-ink-primary tabular-nums">
                                {faq.example}
                              </p>
                            )}

                            {canShowInScreen && (
                              <div className="pt-0.5 flex flex-wrap items-center gap-2">
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  leftIcon={<CompassIcon size={14} />}
                                  onClick={() => launchFaqAction(faq)}
                                >
                                  {faq.screenId === currentScreenId
                                    ? 'Mostrar en pantalla'
                                    : faq.navigateLabel ?? 'Ir y mostrar'}
                                </Button>
                              </div>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {activeTab === 'glossary' && (
            <div className="space-y-4">
              <div className="h-10 rounded-[var(--radius-md)] border border-border-strong bg-surface px-3 flex items-center gap-2 focus-within:border-border-focus focus-within:shadow-[var(--focus-ring)]">
                <SearchIcon size={16} className="text-ink-muted shrink-0" />
                <input
                  ref={glossaryInputRef}
                  type="text"
                  placeholder="Buscar término (ej. IGTF, BCV, Detal)…"
                  value={glossaryQuery}
                  onChange={(e) => setGlossaryQuery(e.target.value)}
                  className="w-full bg-transparent text-[13px] text-ink-primary placeholder:text-ink-muted focus:outline-none"
                />
                {glossaryQuery && (
                  <button
                    type="button"
                    aria-label="Limpiar búsqueda"
                    onClick={() => setGlossaryQuery('')}
                    className="text-ink-muted hover:text-ink-primary cursor-pointer"
                  >
                    <XIcon size={14} />
                  </button>
                )}
              </div>

              {filteredGlossary.length === 0 ? (
                <p className="py-10 text-center text-[13px] text-ink-muted">
                  Sin términos que coincidan con tu búsqueda.
                </p>
              ) : (
                <dl className="border-t border-border-subtle divide-y divide-border-subtle">
                  {filteredGlossary.map((entry) => (
                    <div key={entry.id} className="py-3.5 space-y-1.5">
                      <dt className="text-[13px] font-bold text-ink-primary">{entry.term}</dt>
                      <dd className="text-[13px] leading-relaxed text-ink-secondary">
                        {entry.summary}
                      </dd>
                      {entry.example && (
                        <dd className="mt-1.5 rounded-[var(--radius-md)] border border-border-subtle bg-canvas px-3 py-1.5 text-[12px] font-mono text-ink-primary tabular-nums">
                          {entry.example}
                        </dd>
                      )}
                    </div>
                  ))}
                </dl>
              )}
            </div>
          )}

          {activeTab === 'shortcuts' && (
            <div className="space-y-4">
              <p className="text-[13px] text-ink-secondary leading-relaxed">
                Usa el teclado para trabajar más rápido sin depender del mouse.
              </p>

              <ul className="border-t border-border-subtle divide-y divide-border-subtle">
                {shortcuts.map((item) => (
                  <li
                    key={item.keys}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-ink-primary">{item.label}</p>
                      <p className="text-[11px] text-ink-muted">{item.scope}</p>
                    </div>
                    <kbd className="shrink-0 rounded-[var(--radius-xs)] border border-border-strong bg-subtle px-2 py-1 text-[12px] font-mono font-semibold text-ink-primary">
                      {item.keys}
                    </kbd>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Pie discreto */}
        <footer className="px-5 py-3 border-t border-border-subtle bg-canvas flex items-center justify-between text-[11px] text-ink-muted shrink-0">
          <span>Disponible sin internet en red local</span>
          <span className="font-mono font-semibold text-ink-secondary">F1</span>
        </footer>
      </aside>
    </div>
  );
}
