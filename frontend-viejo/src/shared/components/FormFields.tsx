import { useId, type InputHTMLAttributes, type Ref, type SelectHTMLAttributes } from 'react';

export interface InputFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  error?: string | null;
  tabular?: boolean;
  ref?: Ref<HTMLInputElement>;
}

export function InputField({
  label,
  hint,
  error,
  tabular = false,
  ref,
  id,
  className = '',
  'aria-describedby': ariaDescribedBy,
  ...props
}: InputFieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const messageId = error || hint ? `${inputId}-desc` : undefined;
  const describedBy = [ariaDescribedBy, messageId].filter(Boolean).join(' ') || undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={inputId}
        className="text-[13px] leading-[1.4] font-semibold text-ink-secondary"
      >
        {label}
      </label>

      <input
        ref={ref}
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`min-h-[44px] w-full rounded-md border bg-surface px-3 py-2 text-[14px] text-ink-primary placeholder:text-ink-muted transition-colors focus:border-line-focus disabled:bg-subtle disabled:text-ink-muted ${
          error ? 'border-line-error' : 'border-line-strong'
        } ${tabular ? 'tabular-nums' : ''} ${className}`}
        {...props}
      />

      {error ? (
        <p id={messageId} role="alert" className="text-[12px] leading-[1.4] font-medium text-status-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className="text-[12px] leading-[1.4] font-medium text-ink-secondary">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  options: SelectOption[];
  hint?: string;
  error?: string | null;
}

export function SelectField({
  label,
  options,
  hint,
  error,
  id,
  className = '',
  'aria-describedby': ariaDescribedBy,
  ...props
}: SelectFieldProps) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  const messageId = error || hint ? `${selectId}-desc` : undefined;
  const describedBy = [ariaDescribedBy, messageId].filter(Boolean).join(' ') || undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={selectId}
        className="text-[13px] leading-[1.4] font-semibold text-ink-secondary"
      >
        {label}
      </label>

      <select
        id={selectId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`min-h-[44px] w-full rounded-md border bg-surface px-3 py-2 text-[14px] text-ink-primary transition-colors focus:border-line-focus disabled:bg-subtle disabled:text-ink-muted ${
          error ? 'border-line-error' : 'border-line-strong'
        } ${className}`}
        {...props}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>

      {error ? (
        <p id={messageId} role="alert" className="text-[12px] leading-[1.4] font-medium text-status-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className="text-[12px] leading-[1.4] font-medium text-ink-secondary">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
