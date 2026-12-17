import React, { useId } from 'react';
import { X, WarningCircle } from '@/ui/icons';
import { cn } from './utils';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  prefixIcon?: React.ReactNode;
  prefixText?: string;
  suffixIcon?: React.ReactNode;
  suffixText?: string;
  showClear?: boolean;
  onClear?: () => void;
  containerClassName?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      className,
      containerClassName,
      id: customId,
      label,
      error,
      helperText,
      prefixIcon,
      prefixText,
      suffixIcon,
      suffixText,
      showClear = false,
      onClear,
      disabled,
      value,
      type = 'text',
      ...props
    },
    ref
  ) => {
    const generatedId = useId();
    const inputId = customId || generatedId;
    const errorId = `${inputId}-error`;
    const helperId = `${inputId}-helper`;

    const hasValue = value !== undefined && value !== null && String(value).length > 0;
    const canClear = showClear && hasValue && !disabled && !!onClear;

    return (
      <div className={cn('w-full min-w-0 flex flex-col gap-1.5', containerClassName)}>
        {label && (
          <label
            htmlFor={inputId}
            className="type-caption font-semibold tracking-wider uppercase text-[var(--text-tertiary)] select-none flex items-center justify-between"
          >
            <span>{label}</span>
          </label>
        )}

        <div className="relative flex items-center w-full min-w-0">
          {/* Prefix */}
          {(prefixIcon || prefixText) && (
            <div className="absolute left-3.5 z-10 flex items-center pointer-events-none text-[var(--text-secondary)] select-none [&>svg]:w-4 [&>svg]:h-4">
              {prefixIcon}
              {prefixText && <span className="font-semibold text-sm pl-0.5">{prefixText}</span>}
            </div>
          )}

          <input
            ref={ref}
            id={inputId}
            type={type}
            value={value}
            disabled={disabled}
            aria-invalid={!!error}
            aria-describedby={error ? errorId : helperText ? helperId : undefined}
            className={cn(
              'w-full min-w-0 min-h-[44px] h-11 px-3.5 py-2 text-[16px] leading-[22px] type-body rounded-[16px] transition-all duration-150 scroll-my-3',
              'bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] border border-[var(--glass-border)] shadow-[inset_0_1px_0_var(--glass-highlight)]',
              'placeholder:text-[var(--text-tertiary)]',
              'focus:outline-none focus:ring-2 focus:ring-[var(--accent)] focus:border-[var(--accent)]',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:border-[var(--accent)]',
              'disabled:cursor-not-allowed disabled:opacity-50',
              prefixIcon && prefixText
                ? 'pl-14'
                : prefixText && prefixText.length > 1
                  ? 'pl-12'
                  : (prefixIcon || prefixText) && 'pl-9',
              canClear ? 'pr-12' : (suffixIcon || suffixText) && 'pr-11',
              error &&
                'border-[var(--semantic-expense)] focus:ring-[var(--semantic-expense)] focus:border-[var(--semantic-expense)] focus-visible:ring-[var(--semantic-expense)] focus-visible:border-[var(--semantic-expense)]',
              className
            )}
            {...props}
          />

          {/* Suffix / Clear button with accessible touch target */}
          <div className="absolute right-1.5 z-10 flex items-center gap-1 text-[var(--text-secondary)]">
            {canClear && (
              <button
                type="button"
                onClick={onClear}
                aria-label="Clear input"
                className="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg hover:bg-[rgba(0,0,0,0.05)] dark:hover:bg-[rgba(255,255,255,0.08)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            {!canClear && (suffixIcon || suffixText) && (
              <div className="flex items-center pointer-events-none pr-2 [&>svg]:w-4 [&>svg]:h-4">
                {suffixIcon}
                {suffixText && <span className="type-footnote font-medium pl-0.5">{suffixText}</span>}
              </div>
            )}
          </div>
        </div>

        {/* Error / Helper text */}
        {error ? (
          <p id={errorId} role="alert" className="type-caption text-[var(--semantic-expense)] flex items-center gap-1.5 mt-0.5 font-medium min-w-0 break-words">
            <WarningCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{error}</span>
          </p>
        ) : helperText ? (
          <p id={helperId} className="type-caption text-[var(--text-tertiary)] mt-0.5 min-w-0 break-words">
            {helperText}
          </p>
        ) : null}
      </div>
    );
  }
);

Input.displayName = 'Input';

export const TextField = Input;
