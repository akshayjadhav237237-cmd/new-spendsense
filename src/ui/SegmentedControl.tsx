import React from 'react';
import { hapticSelection } from '@/core/haptics';

export interface SegmentOption<T extends string = string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  ariaLabel?: string;
}

export interface SegmentedControlProps<T extends string = string> {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
  name?: string;
  size?: 'sm' | 'md' | 'lg';
}

export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  className = '',
  name,
  size = 'md',
}: SegmentedControlProps<T>) {
  const generatedId = name;
  void generatedId;
  const heightClass = size === 'sm' ? 'h-9 text-xs' : size === 'lg' ? 'h-12 text-base' : 'h-11 text-sm';

  const handleSelect = (nextValue: T) => {
    if (nextValue !== value) {
      try {
        hapticSelection();
      } catch {
        // ignore in tests
      }
      onChange(nextValue);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    const currentIndex = options.findIndex((o) => o.value === value);
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIndex = (currentIndex + 1) % options.length;
      handleSelect(options[nextIndex].value);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIndex = (currentIndex - 1 + options.length) % options.length;
      handleSelect(options[prevIndex].value);
    } else if (e.key === 'Home') {
      e.preventDefault();
      handleSelect(options[0].value);
    } else if (e.key === 'End') {
      e.preventDefault();
      handleSelect(options[options.length - 1].value);
    }
  };

  return (
    <div
      role="tablist"
      onKeyDown={handleKeyDown}
      className={`relative inline-flex w-full items-center justify-between rounded-[14px] p-1 bg-[var(--color-surface-subtle,rgba(0,0,0,0.04))] dark:bg-[rgba(255,255,255,0.06)] border border-[var(--border-hairline)] select-none ${heightClass} ${className}`}
    >
      {options.map((option) => {
        const isSelected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={isSelected}
            aria-label={option.ariaLabel || option.label}
            onClick={() => handleSelect(option.value)}
            className={`relative z-10 flex flex-1 items-center justify-center gap-1.5 h-full rounded-[10px] font-medium transition-colors duration-150 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] min-h-[44px] min-w-[44px] ${
              isSelected
                ? 'bg-[var(--bg-base)] border border-[var(--border-hairline)] text-[var(--text-primary)] font-semibold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {option.icon && <span className="shrink-0">{option.icon}</span>}
            <span className="truncate">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
