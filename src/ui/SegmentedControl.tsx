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
  const heightClass = size === 'sm' ? 'min-h-[44px] type-caption' : size === 'lg' ? 'h-12 type-body' : 'h-11 type-footnote';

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
      className={`relative inline-flex w-full items-center justify-between rounded-[20px] bg-[var(--accent-subtle)] select-none ${heightClass} ${className}`}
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
            className={`group relative z-10 flex flex-1 self-stretch p-1 rounded-[20px] font-medium cursor-pointer outline-none min-h-[44px] min-w-[44px] ${
              isSelected ? 'text-[var(--accent-foreground)] font-semibold' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-[16px] transition-colors duration-150 group-focus-visible:ring-2 group-focus-visible:ring-[var(--accent)] ${
                isSelected ? 'bg-[var(--accent)] shadow-[0_4px_12px_-6px_var(--accent-glow)]' : ''
              }`}
            >
              {option.icon && <span className="shrink-0">{option.icon}</span>}
              {option.label && <span className="truncate">{option.label}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
