import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportClientError, sanitizeClientText } from '../diagnostics/errorReporter';
import { BrandAttribution } from './BrandAttribution';
import { StateView } from './StateView';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  copied: boolean;
  reportMarkdown: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
    copied: false,
    reportMarkdown: '',
  };

  public static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    const cleanMsg = sanitizeClientText(error?.message || 'Error inesperado en pantalla.', 300);
    const cleanStack = sanitizeClientText(error?.stack || '', 1500);
    const md = [
      '# Error de interfaz — Mostra',
      '',
      `- **Fecha:** ${new Date().toISOString()}`,
      `- **Mensaje:** \`${cleanMsg}\``,
      cleanStack ? `\n\`\`\`text\n${cleanStack}\n\`\`\`` : '',
    ]
      .filter(Boolean)
      .join('\n');

    return {
      hasError: true,
      errorMessage: cleanMsg,
      reportMarkdown: md,
      copied: false,
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    reportClientError({
      origen: 'frontend',
      severidad: 'critico',
      modulo: 'react_boundary',
      codigo_error: error.name || 'REACT_ERROR_BOUNDARY',
      mensaje: error.message || 'Fallo de renderizado en React.',
      traza_sanitizada: [error.stack ?? '', info.componentStack ?? ''].filter(Boolean).join('\n'),
    });
  }

  private handleCopyReport = (): void => {
    if (!navigator.clipboard) return;
    void navigator.clipboard.writeText(this.state.reportMarkdown).then(() => {
      this.setState({ copied: true });
    });
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-dvh flex-col bg-canvas">
        <div className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center p-6">
          <StateView
            kind="error"
            title="Ocurrió un error inesperado"
            description="La pantalla se detuvo para evitar inconsistencias. El incidente fue registrado de forma segura para soporte técnico."
            actionLabel="Recargar aplicación"
            onAction={() => window.location.reload()}
          />
          <button
            type="button"
            onClick={this.handleCopyReport}
            className="mt-3 min-h-[44px] w-full cursor-pointer rounded-md border border-line-strong bg-surface px-4 text-[13px] font-semibold text-ink-primary hover:bg-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-accent"
          >
            {this.state.copied ? 'Reporte técnico copiado' : 'Copiar reporte técnico'}
          </button>
        </div>
        <BrandAttribution />
      </div>
    );
  }
}
