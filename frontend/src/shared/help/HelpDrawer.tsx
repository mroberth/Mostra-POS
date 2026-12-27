import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../components/Button';
import {
  BookOpenIcon,
  CompassIcon,
  HelpCircleIcon,
  SearchIcon,
  XIcon,
} from '../components/Icons';
import {
  filterQuickTasksByRole,
  getGlossaryTerm,
  getScreenGuide,
  searchGlossary,
} from './catalog';
import { hasSeenTour } from './tourStorage';
import type { HelpGlossaryTerm, HelpScreenId, UserRoleCode } from './types';

export interface HelpDrawerProps {
  isOpen: boolean;
  screenId: HelpScreenId;
  roleCode: UserRoleCode;
  userId?: number | null;
  onClose: () => void;
  onStartTour: () => boolean;
}

type HelpTab = 'screen' | 'glossary';

export function HelpDrawer({
  isOpen,
  screenId,
  roleCode,
  userId,
  onClose,
  onStartTour,
}: HelpDrawerProps) {
  const [activeTab, setActiveTab] = useState<HelpTab>('screen');
  const [glossaryQuery, setGlossaryQuery] = useState('');
  const [expandedTermId, setExpandedTermId] = useState<string | null>(null);
  const [tourNotice, setTourNotice] = useState<string | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  const guide = getScreenGuide(screenId);
  const quickTasks = useMemo(
    () => filterQuickTasksByRole(guide.quickTasks, roleCode),
    [guide.quickTasks, roleCode],
  );
  const screenTerms = useMemo(
    () =>
      guide.glossaryIds
        .map((id) => getGlossaryTerm(id))
        .filter((term): term is HelpGlossaryTerm => Boolean(term)),
    [guide.glossaryIds],
  );
  const filteredGlossary = useMemo(() => searchGlossary(glossaryQuery), [glossaryQuery]);
  const tourAlreadySeen = hasSeenTour(userId, screenId);

  useEffect(() => {
    if (!isOpen) return;
    setTourNotice(null);
    setActiveTab('screen');
    closeButtonRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose, screenId]);

  if (!isOpen) return null;

  const handleLaunchTour = () => {
    onClose();
    window.requestAnimationFrame(() => {
      const started = onStartTour();
      if (!started) {
        setTourNotice('No hay elementos visibles en esta pantalla para iniciar el recorrido.');
      }
    });
  };

  const openTermInGlossary = (termId: string) => {
    setGlossaryQuery('');
    setExpandedTermId(termId);
    setActiveTab('glossary');
  };

  return (
    <div
      data-print-hide
      className="fixed inset-0 z-50 flex justify-end print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label={`Ayuda de ${guide.title}`}
    >
      <div
        className="fixed inset-0 bg-overlay"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside className="relative z-10 flex h-full w-full max-w-[430px] flex-col border-l border-line-subtle bg-surface shadow-floating">
        {/* Cabecera */}
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-line-subtle px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-ink-primary">
              <HelpCircleIcon size={20} className="shrink-0 text-brand-interactive" />
              <h2 className="truncate text-[17px] leading-snug font-bold">Ayuda · {guide.title}</h2>
            </div>
            <p className="mt-1 text-[13px] leading-relaxed text-ink-secondary">{guide.summary}</p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Cerrar panel de ayuda"
            className="inline-flex h-11 w-11 -mt-1 -mr-2 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-secondary hover:bg-subtle hover:text-ink-primary"
          >
            <XIcon size={20} />
          </button>
        </header>

        {/* Pestañas */}
        <div
          role="tablist"
          aria-label="Secciones de ayuda"
          className="grid shrink-0 grid-cols-2 gap-1 border-b border-line-subtle px-4 pt-2"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'screen'}
            onClick={() => setActiveTab('screen')}
            className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 border-b-2 text-[13px] font-semibold transition-colors ${
              activeTab === 'screen'
                ? 'border-brand-accent text-ink-primary'
                : 'border-transparent text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <CompassIcon size={16} />
            <span>Esta pantalla</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'glossary'}
            onClick={() => setActiveTab('glossary')}
            className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 border-b-2 text-[13px] font-semibold transition-colors ${
              activeTab === 'glossary'
                ? 'border-brand-accent text-ink-primary'
                : 'border-transparent text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <BookOpenIcon size={16} />
            <span>Glosario</span>
          </button>
        </div>

        {/* Contenido */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {activeTab === 'screen' ? (
            <div className="space-y-5">
              {/* CTA principal único: recorrido interactivo */}
              <section className="rounded-lg border border-line-subtle bg-subtle p-4">
                <p className="text-[13px] font-bold text-ink-primary">
                  {tourAlreadySeen ? 'Repasar recorrido interactivo' : '¿Primera vez en esta pantalla?'}
                </p>
                <p className="mt-1 text-[12px] leading-relaxed text-ink-secondary">
                  Te señalamos paso a paso cada zona importante directamente sobre la interfaz.
                </p>
                <Button
                  variant="primary"
                  size="md"
                  className="mt-3 min-h-[44px] w-full"
                  leftIcon={<CompassIcon size={16} />}
                  onClick={handleLaunchTour}
                >
                  {tourAlreadySeen ? 'Repetir recorrido guiado' : 'Iniciar recorrido guiado'}
                </Button>
                {tourNotice && (
                  <p className="mt-2 text-[12px] font-medium text-status-warning">{tourNotice}</p>
                )}
              </section>

              {/* Tareas rápidas paso a paso */}
              {quickTasks.length > 0 && (
                <section className="space-y-3">
                  <h3 className="text-[14px] font-bold text-ink-primary">Cómo hacer tareas rápidas</h3>
                  <div className="space-y-2.5">
                    {quickTasks.map((task) => (
                      <article
                        key={task.id}
                        className="rounded-lg border border-line-subtle bg-surface p-3.5"
                      >
                        <h4 className="text-[13px] font-bold text-ink-primary">{task.title}</h4>
                        <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-[12px] leading-relaxed text-ink-secondary">
                          {task.steps.map((step, index) => (
                            <li key={index}>{step}</li>
                          ))}
                        </ol>
                      </article>
                    ))}
                  </div>
                </section>
              )}

              {/* Atajos de teclado (si aplican) */}
              {guide.shortcuts && guide.shortcuts.length > 0 && (
                <section className="space-y-2.5">
                  <h3 className="text-[14px] font-bold text-ink-primary">Atajos de teclado</h3>
                  <div className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
                    <ul className="divide-y divide-line-subtle">
                      {guide.shortcuts.map((shortcut) => (
                        <li
                          key={shortcut.keys}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[12px]"
                        >
                          <span className="text-ink-secondary">{shortcut.description}</span>
                          <kbd className="shrink-0 rounded-sm border border-line-strong bg-subtle px-2 py-0.5 font-mono text-[11px] font-bold text-ink-primary">
                            {shortcut.keys}
                          </kbd>
                        </li>
                      ))}
                    </ul>
                  </div>
                </section>
              )}

              {/* Conceptos clave de esta pantalla */}
              {screenTerms.length > 0 && (
                <section className="space-y-2.5">
                  <h3 className="text-[14px] font-bold text-ink-primary">
                    Conceptos clave en lenguaje simple
                  </h3>
                  <div className="space-y-2">
                    {screenTerms.map((term) => (
                      <button
                        key={term.id}
                        type="button"
                        onClick={() => openTermInGlossary(term.id)}
                        className="flex w-full cursor-pointer flex-col items-start rounded-lg border border-line-subtle bg-surface p-3 text-left transition-colors hover:bg-subtle"
                      >
                        <span className="text-[13px] font-semibold text-ink-primary">
                          {term.term}
                        </span>
                        <span className="mt-0.5 text-[12px] text-ink-secondary">{term.short}</span>
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="relative">
                <SearchIcon
                  size={16}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted"
                />
                <input
                  type="search"
                  value={glossaryQuery}
                  onChange={(e) => setGlossaryQuery(e.target.value)}
                  placeholder="Buscar término (ej. IGTF, IVA, BCV, Kardex)"
                  aria-label="Buscar en el glosario"
                  className="min-h-[44px] w-full rounded-md border border-line-strong bg-surface pl-9 pr-3 text-[13px] text-ink-primary placeholder:text-ink-muted focus:border-line-focus"
                />
              </div>

              {filteredGlossary.length === 0 ? (
                <div className="rounded-lg border border-line-subtle bg-subtle p-4 text-center">
                  <p className="text-[13px] font-semibold text-ink-primary">
                    Sin coincidencias para «{glossaryQuery.trim()}»
                  </p>
                  <p className="mt-1 text-[12px] text-ink-secondary">
                    Prueba con palabras como IVA, IGTF, tasa, vuelto o cierre.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredGlossary.map((entry) => {
                    const isExpanded =
                      expandedTermId === entry.id || glossaryQuery.trim().length > 0;
                    return (
                      <article
                        key={entry.id}
                        className="rounded-lg border border-line-subtle bg-surface"
                      >
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() =>
                            setExpandedTermId((prev) => (prev === entry.id ? null : entry.id))
                          }
                          className="flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 text-left"
                        >
                          <div className="min-w-0">
                            <p className="text-[13px] font-bold text-ink-primary">{entry.term}</p>
                            {!isExpanded && (
                              <p className="mt-0.5 text-[12px] text-ink-secondary">{entry.short}</p>
                            )}
                          </div>
                          <span className="shrink-0 text-[12px] font-semibold text-brand-interactive">
                            {isExpanded ? 'Ocultar' : 'Ver'}
                          </span>
                        </button>
                        {isExpanded && (
                          <div className="space-y-2 border-t border-line-subtle px-3.5 py-3 text-[12px] leading-relaxed">
                            <p className="text-ink-secondary">{entry.explanation}</p>
                            {entry.example && (
                              <p className="rounded-md border border-line-subtle bg-subtle px-2.5 py-2 text-ink-primary tabular-nums">
                                <span className="font-semibold">Ejemplo: </span>
                                {entry.example}
                              </p>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Pie discreto */}
        <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-line-subtle bg-canvas px-5 py-3 text-[11px] text-ink-muted">
          <span>Disponible sin conexión a Internet</span>
          <span className="font-mono font-semibold">F1 · Esc</span>
        </footer>
      </aside>
    </div>
  );
}
