import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { SpinnerIcon } from './Icons';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'pos';
export type ButtonSize = 'sm' | 'md' | 'pos';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-brand-primary text-brand-primary-fg border border-transparent hover:bg-brand-primary-hover active:bg-brand-primary',
  secondary:
    'bg-surface text-ink-primary border border-border-strong hover:bg-subtle active:bg-chrome',
  ghost:
    'bg-transparent text-ink-secondary border border-transparent hover:bg-subtle hover:text-ink-primary',
  danger:
    'bg-status-danger text-brand-primary-fg border border-transparent hover:opacity-95',
  // OBLIGATORIO WCAG: tinta #0A1136 sobre #26D3B4 (nunca blanco)
  pos:
    'bg-brand-accent text-brand-accent-fg border border-transparent hover:bg-brand-accent-hover font-bold',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-[var(--control-sm)] px-3 text-[13px] rounded-[var(--radius-sm)] gap-1.5',
  md: 'h-[var(--control-md)] px-4 text-[14px] rounded-[var(--radius-md)] gap-2',
  pos: 'h-[var(--control-pos)] px-5 text-[15px] rounded-[var(--radius-md)] gap-2',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'md',
    loading = false,
    leftIcon,
    rightIcon,
    fullWidth = false,
    disabled,
    className = '',
    type = 'button',
    children,
    ...rest
  },
  ref,
) {
  const isDisabled = disabled || loading;

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={[
        'inline-flex items-center justify-center font-semibold leading-none whitespace-nowrap select-none',
        'transition-colors duration-150 cursor-pointer',
        'disabled:opacity-55 disabled:cursor-not-allowed disabled:pointer-events-none',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        fullWidth ? 'w-full' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {loading ? <SpinnerIcon size={16} /> : leftIcon}
      <span>{children}</span>
      {!loading && rightIcon}
    </button>
  );
});
