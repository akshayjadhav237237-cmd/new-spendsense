/**
 * SpendSense v2 - BorrowerProfileModal Component
 * Full bottom sheet modal presenting the comprehensive Profile Screen.
 */

import React from 'react';
import { User } from '@/ui/icons';
import { BottomSheet } from '../../ui/BottomSheet';
import { BorrowerProfileView } from './BorrowerProfileView';
import type { BorrowerProfileModalProps } from './types';

export const BorrowerProfileModal: React.FC<BorrowerProfileModalProps> = ({
  isOpen,
  onClose,
  borrowerId,
  borrowerName,
  onGenerateStatement,
}) => {
  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2">
          <User className="w-5 h-5 text-[var(--accent)]" />
          <span className="font-semibold text-[var(--text-primary)]">Profile</span>
        </div>
      }
      maxHeight="95vh"
      className="pb-safe"
    >
      <div className="pt-2">
        <BorrowerProfileView
          borrowerId={borrowerId}
          borrowerName={borrowerName}
          onClose={onClose}
          onGenerateStatement={onGenerateStatement}
        />
      </div>
    </BottomSheet>
  );
};
