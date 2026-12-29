/** SpendSense v2 - Bank SMS sheet, opened from Settings and the Home suggestion. */

import React from 'react';
import { BottomSheet } from '../../../ui/BottomSheet';
import { useSmsInbox } from '../useSmsInbox';
import { SmsReviewPanel } from './SmsReviewPanel';

export interface SmsInboxSheetProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SmsInboxSheet: React.FC<SmsInboxSheetProps> = ({ isOpen, onClose }) => {
  const inbox = useSmsInbox();
  const count = inbox.items.length;

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2">
          <span className="type-headline font-bold text-[var(--text-primary)]">SMS inbox</span>
          {count > 0 && (
            <span className="px-2 py-0.5 type-caption font-semibold rounded-full bg-[var(--accent-subtle)] text-[var(--accent)] font-tabular">
              {count}
            </span>
          )}
        </div>
      }
      description="From your bank and UPI SMS"
      maxHeight="92vh"
    >
      <div className="pb-4">
        <SmsReviewPanel inbox={inbox} />
      </div>
    </BottomSheet>
  );
};
