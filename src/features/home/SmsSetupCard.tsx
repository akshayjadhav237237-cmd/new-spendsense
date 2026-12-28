import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { ChatCircleDots, X } from '@/ui/icons';
import { useSettings } from '../../core/data/useSettings';
import { SMS_CARD_DISMISSED_KEY, shouldOfferSmsImport } from './smsSetup';

const LazySmsInboxSheet = lazy(() =>
  import('../sms/components/SmsInboxSheet').then((m) => ({ default: m.SmsInboxSheet }))
);

const isAndroid = Capacitor.getPlatform() === 'android';

/** One quiet row on Home that points to SMS import until it is set up or dismissed. Asks for nothing itself. */
export const SmsSetupCard: React.FC = () => {
  const { getSetting, setSetting, loading } = useSettings();
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (!isAndroid) return;
    let active = true;
    // Only checks; asking happens inside the SMS sheet, after its own explanation.
    import('../sms/smsQueueSync')
      .then((m) => m.capacitorSmsBridge.checkReadPermission())
      .then((granted) => {
        if (active) setHasPermission(granted);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [isOpen]);

  const show = shouldOfferSmsImport({ isAndroid, settingsLoading: loading, getSetting, hasPermission });
  if (!show && !isOpen) return null;

  return (
    <>
      {show && (
        <div className="glass flex items-center gap-1 rounded-[24px] pl-3 pr-1">
          <button
            type="button"
            onClick={() => setIsOpen(true)}
            className="flex min-h-[56px] min-w-0 flex-1 items-center gap-3 rounded-[20px] py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent-subtle)] text-[var(--accent)]">
              <ChatCircleDots size={20} weight="regular" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block type-subhead font-medium leading-snug text-[var(--text-primary)]">Add from bank SMS</span>
              <span className="block type-caption text-[var(--text-tertiary)]">Read on your phone. You check each one.</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => void setSetting(SMS_CARD_DISMISSED_KEY, '1')}
            aria-label="Hide SMS import suggestion"
            className="flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-[var(--text-tertiary)] outline-none transition-colors hover:text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {isOpen && (
        <Suspense fallback={null}>
          <LazySmsInboxSheet isOpen onClose={() => setIsOpen(false)} />
        </Suspense>
      )}
    </>
  );
};
