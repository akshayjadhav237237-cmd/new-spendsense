import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { Check, User, Moon, Sun } from '@/ui/icons';
import { useSettings } from '../../core/data/useSettings';
import { useTheme } from '../../theme';
import { Button, Input, SegmentedControl } from '../../ui';
import { logError } from '@/core/logging';
import { Capacitor } from '@capacitor/core';

export interface OnboardingModalProps {
  isOpen?: boolean;
  onClose?: () => void;
  onComplete?: () => void;
  forceOpen?: boolean;
}

const CURRENCY_OPTIONS = [
  { symbol: '₹', label: 'INR (₹)' },
  { symbol: '$', label: 'USD ($)' },
  { symbol: '€', label: 'EUR (€)' },
  { symbol: '£', label: 'GBP (£)' },
  { symbol: '¥', label: 'JPY (¥)' },
  { symbol: 'د.إ', label: 'AED (د.إ)' },
];

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  isOpen: propIsOpen,
  onClose,
  onComplete,
  forceOpen = false,
}) => {
  const { getSetting, setSetting, loading: settingsLoading } = useSettings();
  const { theme, setMode } = useTheme();
  const shouldReduceMotion = useReducedMotion();

  const [profileName, setProfileName] = useState<string>('');
  const [currency, setCurrency] = useState<string>('₹');
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const isSavingRef = useRef(false);

  // On the phone the database is the source of truth. Android's backup can
  // restore WebView storage (and this flag) after a reinstall while the
  // database starts empty, which used to skip onboarding on a fresh install.
  const hasCompleted =
    getSetting('has_completed_onboarding') === 'true' ||
    (!Capacitor.isNativePlatform() &&
      typeof window !== 'undefined' &&
      localStorage.getItem('spendsense_onboarding_dismissed') === 'true');
  const shouldShow = forceOpen || (propIsOpen !== undefined ? propIsOpen : !settingsLoading && !hasCompleted);

  useEffect(() => {
    if (!settingsLoading) {
      const savedName = getSetting('user_name', '');
      const savedCurr = getSetting('currency_symbol', '') || getSetting('currency', '₹');
      if (savedName) setProfileName(savedName);
      if (savedCurr) setCurrency(savedCurr);
    }
  }, [settingsLoading, getSetting]);

  if (!shouldShow) return null;

  const handleFinishOnboarding = async () => {
    if (isSavingRef.current) return;
    isSavingRef.current = true;
    setIsSaving(true);
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem('spendsense_onboarding_dismissed', 'true');
      }
      await setSetting('has_completed_onboarding', 'true');
      await setSetting('user_name', profileName.trim());
      await setSetting('currency_symbol', currency || '₹');
      await setSetting('appearance', theme.mode);
      onComplete?.();
      onClose?.();
    } catch (e) {
      void logError('APP', e, { where: 'OnboardingModal.handleFinishOnboarding' });
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45">
        <motion.div
          initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96 }}
          transition={{ duration: shouldReduceMotion ? 0 : 0.15 }}
          className="w-full max-w-[380px] max-h-full overflow-y-auto rounded-[24px] bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-6 shadow-[var(--shadow-elevated)] flex flex-col gap-5"
          role="dialog"
          aria-modal="true"
          aria-labelledby="onboarding-title"
        >
          <h1 id="onboarding-title" className="type-title font-bold text-[var(--text-primary)]">
            Welcome
          </h1>

          <div className="space-y-4">
            <Input
              label="Display name"
              placeholder="e.g. Rahul Sharma"
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              prefixIcon={<User size={20} />}
            />

            <div className="space-y-1.5">
              <label className="type-caption font-semibold text-[var(--text-tertiary)]">
                Currency
              </label>
              <div className="grid grid-cols-3 gap-2">
                {CURRENCY_OPTIONS.map((c) => (
                  <button
                    key={c.symbol}
                    type="button"
                    onClick={() => setCurrency(c.symbol)}
                    className={`min-h-[44px] h-11 rounded-[12px] border type-subhead font-tabular font-medium transition-colors ${
                      currency === c.symbol
                        ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--text-primary)] font-bold'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-glass)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="type-caption font-semibold text-[var(--text-tertiary)]">
                Appearance
              </label>
              <SegmentedControl
                options={[
                  { value: 'light', label: 'Light', icon: <Sun size={20} /> },
                  { value: 'dark', label: 'Dark', icon: <Moon size={20} /> },
                ]}
                value={theme.resolvedMode}
                onChange={(m) => setMode(m as 'light' | 'dark')}
              />
            </div>
          </div>

          {Capacitor.getPlatform() === 'android' && (
            <p className="type-footnote text-[var(--text-secondary)]">
              Sovane can also turn bank and UPI messages into expenses. You can turn that on later.
            </p>
          )}

          <Button
            variant="primary"
            size="md"
            isLoading={isSaving}
            onClick={handleFinishOnboarding}
            rightIcon={<Check size={20} />}
            className="w-full min-h-[44px]"
          >
            Get started
          </Button>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default OnboardingModal;
