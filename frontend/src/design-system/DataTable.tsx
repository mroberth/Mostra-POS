import type { ReactNode } from 'react';
import { StateView } from './StateView';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'center' | 'right';
  widthClassName?: string;
  render: (row: T) => ReactNode;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string | number;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  onRowClick?: (row: T) => void;
  renderMobileCard?: (row: T) => ReactNode;
  className?: string;
}

const ALIGN_MAP = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
};

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  error = null,
  onRetry,
  emptyTitle = 'Sin registros todavía',
  emptyDescription = 'Cuando existan movimientos aparecerán aquí.',
  emptyAction,
  onRowClick,
  renderMobileCard,
  className = '',
}: DataTableProps<T>) {
  if (loading) {
    return <StateView status="loading" rows={5} />;
  }

  if (error) {
    return <StateView status="error" title="No se pudieron cargar los datos" description={error} onRetry={onRetry} />;
  }

  if (rows.length === 0) {
    return (
      <StateView
        status="empty"
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
      />
    );
  }

  return (
    <div className={className}>
      {renderMobileCard && (
        <div className="flex flex-col gap-3 sm:hidden">
          {rows.map((row) => (
            <div key={rowKey(row)}>{renderMobileCard(row)}</div>
          ))}
        </div>
      )}

      <div
        className={[
          'overflow-x-auto rounded-[var(--radius-lg)] border border-border-subtle bg-surface',
          renderMobileCard ? 'hidden sm:block' : 'block',
        ].join(' ')}
      >
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-border-subtle bg-subtle">
              {columns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  className={[
                    'px-4 py-2.5 text-[12px] font-semibold text-ink-secondary whitespace-nowrap',
                    ALIGN_MAP[col.align ?? 'left'],
                    col.widthClassName ?? '',
                  ].join(' ')}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={[
                  'min-h-[46px] transition-colors duration-100',
                  onRowClick ? 'cursor-pointer hover:bg-selected/60' : 'hover:bg-canvas',
                ].join(' ')}
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={[
                      'px-4 py-3 text-[14px] text-ink-primary align-middle',
                      ALIGN_MAP[col.align ?? 'left'],
                    ].join(' ')}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
