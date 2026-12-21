import React, { useRef } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { hapticSelection } from '@/core/haptics';
import { cn } from './utils';

export interface SegmentOption<T extends string = string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  ariaLabel?: string;
  id?: string;
  badge?: React.ReactNode;
  activeBgClassName?: string;
  activeTextClassName?: string;
}

export interface SegmentedControlProps<T extends string = string> {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
  name?: string;
  ariaLabel?: string;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'subtle' | 'glass';
}

const SLIDE_SPRING = { type: 'spring' as const, stiffness: 500, damping: 40 };

export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  className = '',
  name,
  ariaLabel,
  size = 'md',
  variant = 'subtle',
}: SegmentedControlProps<T>) {
  const prefersReducedMotion = useReducedMotion();
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeIndex = Math.max(0, options.findIndex((o) => o.value === value));
  const activeOption = options[activeIndex];
  const heightClass = size === 'sm' ? 'min-h-[44px] type-caption' : size === 'lg' ? 'min-h-[48px] type-body' : 'min-h-[44px] type-footnote';
  const trackBg = variant === 'glass' ? 'glass-flat' : 'bg-[var(--accent-subtle)]';

  const handleSelect = (nextValue: T, focusIndex?: number) => {
    if (nextValue !== value) {
      try {
        hapticSelection();
      } catch {
        // ignore in tests
      }
      onChange(nextValue);
    }
    if (typeof focusIndex === 'number') {
      buttonRefs.current[focusIndex]?.focus();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (options.length === 0) return;
    const currentIndex = activeIndex;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIndex = (currentIndex + 1) % options.length;
      handleSelect(options[nextIndex].value, nextIndex);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIndex = (currentIndex - 1 + options.length) % options.length;
      handleSelect(options[prevIndex].value, prevIndex);
    } else if (e.key === 'Home') {
      e.preventDefault();
      handleSelect(options[0].value, 0);
    } else if (e.key === 'End') {
      e.preventDefault();
      const last = options.length - 1;
      handleSelect(options[last].value, last);
    }
  };

  const indicatorWidth = options.length > 0 ? `${100 / options.length}%` : '0%';

  return (
    <div
      role="tablist"
      aria-label={ariaLabel || name}
      onKeyDown={handleKeyDown}
      className={cn(
        'relative inline-flex w-full rounded-[20px] p-1 select-none',
        trackBg,
        heightClass,
        className
      )}
    >
      <div
        className="relative grid w-full items-stretch"
        style={{ gridTemplateColumns: `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))` }}
      >
        {options.length > 0 && (
          <motion.span
            aria-hidden="true"
            initial={false}
            animate={{ x: `${activeIndex * 100}%` }}
            transition={prefersReducedMotion ? { duration: 0 } : SLIDE_SPRING}
            style={{ width: indicatorWidth }}
            className={cn(
              'pointer-events-none absolute inset-y-0 left-0 rounded-[16px] shadow-sm transition-colors duration-150',
              activeOption?.activeBgClassName || 'bg-[var(--accent)]'
            )}
          />
        )}
        {options.map((option, idx) => {
          const isSelected = option.value === value;
          return (
            <button
              key={option.value}
              ref={(el) => {
                buttonRefs.current[idx] = el;
              }}
              id={option.id}
              type="button"
              role="tab"
              tabIndex={isSelected ? 0 : -1}
              aria-selected={isSelected}
              aria-label={option.ariaLabel || option.label}
              onClick={() => handleSelect(option.value)}
              className={cn(
                'relative z-10 flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-[16px] px-2 cursor-pointer outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-1 whitespace-nowrap',
                isSelected
                  ? cn(option.activeTextClassName || 'text-[var(--accent-foreground)]', 'font-semibold')
                  : 'font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )}
            >
              {option.icon && <span className="shrink-0">{option.icon}</span>}
              {option.label && <span className="truncate">{option.label}</span>}
              {option.badge}
            </button>
          );
        })}
      </div>
    </div>
  );
}
