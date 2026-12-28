import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  leftIcon?: ReactNode;
  isLoading?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-brand-primary text-brand-primary-fg border-brand-primary hover:bg-brand-primary-hover active:bg-brand-primary-hover',
  secondary:
    'bg-surface text-ink-primary border-line-strong hover:bg-subtle active:bg-subtle',
  ghost:
    'bg-transparent text-ink-secondary border-transparent hover:bg-subtle hover:text-ink-primary active:bg-subtle',
  danger:
    'bg-status-danger-bg text-status-danger border-status-danger-border hover:bg-status-danger-border/40',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[36px] px-3 text-[13px] gap-1.5',
  md: 'min-h-[40px] px-4 text-[13px] gap-2',
  lg: 'min-h-[44px] px-5 text-[14px] gap-2',
};

export function Button({
  variant = 'primary',
  size = 'md',
  leftIcon,
  isLoading = false,
  disabled,
  className = '',
  type = 'button',
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || isLoading}
      aria-busy={isLoading || undefined}
      className={`inline-flex cursor-pointer items-center justify-center rounded-md border font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-55 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...props}
    >
      {leftIcon && <span className="shrink-0">{leftIcon}</span>}
      <span>{children}</span>
    </button>
  );
}
