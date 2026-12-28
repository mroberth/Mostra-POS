import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { AlertCircleIcon } from './Icons';

interface BaseFieldProps {
  label?: string;
  hint?: string;
  error?: string | null;
  required?: boolean;
  labelRight?: ReactNode;
  containerClassName?: string;
}

export interface InputFieldProps
  extends BaseFieldProps,
    Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  leftAdornment?: ReactNode;
  rightAdornment?: ReactNode;
  controlSize?: 'md' | 'pos';
  mono?: boolean;
}

export const InputField = forwardRef<HTMLInputElement, InputFieldProps>(function InputField(
  {
    id,
    label,
    hint,
    error,
    required,
    labelRight,
    leftAdornment,
    rightAdornment,
    controlSize = 'md',
    mono = false,
    containerClassName = '',
    className = '',
    ...rest
  },
  ref,
) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const messageId = `${fieldId}-msg`;
  const hasError = Boolean(error);

  return (
    <div className={`flex flex-col gap-1.5 ${containerClassName}`}>
      {(label || labelRight) && (
        <div className="flex items-center justify-between gap-2">
          {label && (
            <label
              htmlFor={fieldId}
              className="text-[13px] font-semibold text-ink-primary leading-snug"
            >
              {label}
              {required && <span className="text-status-danger ml-0.5">*</span>}
            </label>
          )}
          {labelRight}
        </div>
      )}

      <div
        className={[
          'flex items-center gap-2 rounded-[var(--radius-md)] border bg-surface px-3 transition-all duration-150',
          controlSize === 'pos' ? 'min-h-[var(--control-pos)]' : 'min-h-[var(--control-md)]',
          hasError
            ? 'border-border-error focus-within:shadow-[var(--focus-ring-error)]'
            : 'border-border-strong focus-within:border-border-focus focus-within:shadow-[var(--focus-ring)]',
          rest.disabled ? 'bg-subtle text-ink-disabled cursor-not-allowed' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {leftAdornment && <span className="text-ink-muted shrink-0 flex items-center">{leftAdornment}</span>}

        <input
          ref={ref}
          id={fieldId}
          aria-invalid={hasError || undefined}
          aria-describedby={hasError || hint ? messageId : undefined}
          className={[
            'w-full bg-transparent text-[14px] text-ink-primary placeholder:text-ink-muted focus:outline-none',
            mono ? 'font-mono tabular-nums' : '',
            className,
          ]
            .filter(Boolean)
            .join(' ')}
          {...rest}
        />

        {hasError && !rightAdornment && (
          <AlertCircleIcon size={16} className="text-border-error shrink-0" />
        )}
        {rightAdornment && <span className="shrink-0 flex items-center">{rightAdornment}</span>}
      </div>

      {hasError ? (
        <p id={messageId} role="alert" className="text-[12px] font-medium text-status-danger leading-snug">
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className="text-[12px] text-ink-muted leading-snug">
          {hint}
        </p>
      ) : null}
    </div>
  );
});

export interface TextareaFieldProps
  extends BaseFieldProps,
    TextareaHTMLAttributes<HTMLTextAreaElement> {}

export const TextareaField = forwardRef<HTMLTextAreaElement, TextareaFieldProps>(
  function TextareaField(
    { id, label, hint, error, required, labelRight, containerClassName = '', className = '', ...rest },
    ref,
  ) {
    const generatedId = useId();
    const fieldId = id ?? generatedId;
    const messageId = `${fieldId}-msg`;
    const hasError = Boolean(error);

    return (
      <div className={`flex flex-col gap-1.5 ${containerClassName}`}>
        {(label || labelRight) && (
          <div className="flex items-center justify-between gap-2">
            {label && (
              <label htmlFor={fieldId} className="text-[13px] font-semibold text-ink-primary">
                {label}
                {required && <span className="text-status-danger ml-0.5">*</span>}
              </label>
            )}
            {labelRight}
          </div>
        )}

        <textarea
          ref={ref}
          id={fieldId}
          aria-invalid={hasError || undefined}
          aria-describedby={hasError || hint ? messageId : undefined}
          className={[
            'w-full rounded-[var(--radius-md)] border bg-surface px-3 py-2 text-[14px] text-ink-primary placeholder:text-ink-muted transition-all duration-150 focus:outline-none',
            hasError
              ? 'border-border-error focus:shadow-[var(--focus-ring-error)]'
              : 'border-border-strong focus:border-border-focus focus:shadow-[var(--focus-ring)]',
            className,
          ]
            .filter(Boolean)
            .join(' ')}
          {...rest}
        />

        {hasError ? (
          <p id={messageId} role="alert" className="text-[12px] font-medium text-status-danger">
            {error}
          </p>
        ) : hint ? (
          <p id={messageId} className="text-[12px] text-ink-muted">
            {hint}
          </p>
        ) : null}
      </div>
    );
  },
);

export interface SelectFieldProps
  extends BaseFieldProps,
    SelectHTMLAttributes<HTMLSelectElement> {}

export const SelectField = forwardRef<HTMLSelectElement, SelectFieldProps>(function SelectField(
  { id, label, hint, error, required, labelRight, containerClassName = '', className = '', children, ...rest },
  ref,
) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const messageId = `${fieldId}-msg`;
  const hasError = Boolean(error);

  return (
    <div className={`flex flex-col gap-1.5 ${containerClassName}`}>
      {(label || labelRight) && (
        <div className="flex items-center justify-between gap-2">
          {label && (
            <label htmlFor={fieldId} className="text-[13px] font-semibold text-ink-primary">
              {label}
              {required && <span className="text-status-danger ml-0.5">*</span>}
            </label>
          )}
          {labelRight}
        </div>
      )}

      <select
        ref={ref}
        id={fieldId}
        aria-invalid={hasError || undefined}
        aria-describedby={hasError || hint ? messageId : undefined}
        className={[
          'h-[var(--control-md)] w-full rounded-[var(--radius-md)] border bg-surface px-3 text-[14px] text-ink-primary transition-all duration-150 focus:outline-none',
          hasError
            ? 'border-border-error focus:shadow-[var(--focus-ring-error)]'
            : 'border-border-strong focus:border-border-focus focus:shadow-[var(--focus-ring)]',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        {...rest}
      >
        {children}
      </select>

      {hasError ? (
        <p id={messageId} role="alert" className="text-[12px] font-medium text-status-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className="text-[12px] text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
});
