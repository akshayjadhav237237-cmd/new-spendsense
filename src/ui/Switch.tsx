import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { hapticImpact } from '@/core/haptics';

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
  id?: string;
  className?: string;
}

export const Switch: React.FC<SwitchProps> = ({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
  id,
  className = '',
}) => {
  const shouldReduceMotion = useReducedMotion();

  const handleToggle = () => {
    if (disabled) return;
    try {
      hapticImpact('light');
    } catch {
      // ignore
    }
    onChange(!checked);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      handleToggle();
    }
  };

  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={handleToggle}
      onKeyDown={handleKeyDown}
      className={`relative inline-flex items-center h-8 w-14 shrink-0 cursor-pointer rounded-full p-0.5 transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] min-h-[44px] min-w-[44px] justify-center ${
        disabled ? 'opacity-50 cursor-not-allowed' : ''
      } ${className}`}
    >
      <span
        className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors duration-200 ${
          checked
            ? 'bg-[var(--accent)]'
            : 'bg-[color-mix(in_oklab,var(--text-muted)_45%,transparent)]'
        }`}
      >
        <motion.span
          initial={false}
          animate={{ x: checked ? 22 : 2 }}
          transition={
            shouldReduceMotion
              ? { duration: 0.1 }
              : { type: 'spring', stiffness: 500, damping: 32 }
          }
          className={`inline-block h-6 w-6 rounded-full shadow-sm ring-0 ${
            checked ? 'bg-[var(--accent-foreground)]' : 'bg-white'
          }`}
        />
      </span>
    </button>
  );
};
