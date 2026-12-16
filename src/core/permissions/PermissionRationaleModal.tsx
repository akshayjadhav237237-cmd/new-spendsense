import React from 'react';
import { BottomSheet } from '../../ui/BottomSheet';
import { Button } from '../../ui/button';
import { PERMISSION_RATIONALES, type AppPermissionName, openAppSettings } from './permissionHelper';
import { CheckCircle, Gear } from '@/ui/icons';

interface PermissionRationaleModalProps {
  isOpen: boolean;
  permission: AppPermissionName;
  isPermanentlyDenied?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const PermissionRationaleModal: React.FC<PermissionRationaleModalProps> = ({
  isOpen,
  permission,
  isPermanentlyDenied = false,
  onConfirm,
  onCancel,
}) => {
  const info = PERMISSION_RATIONALES[permission];
  if (!info) return null;

  return (
    <BottomSheet isOpen={isOpen} onClose={onCancel} title={info.title}>
      <div className="space-y-4 pt-1 pb-4">
        <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed">
          {info.description}
        </p>

        {/* Benefits list */}
        <div className="p-3.5 rounded-2xl bg-[var(--color-surface-subtle)] border border-[var(--color-border-subtle)] space-y-2.5">
          <p className="text-xs font-semibold text-[var(--color-text-primary)] uppercase tracking-wider">
            Why SpendSense needs this:
          </p>
          {info.benefits.map((benefit, idx) => (
            <div key={idx} className="flex items-start gap-2 text-xs text-[var(--color-text-secondary)]">
              <CheckCircle size={20} className="text-emerald-500 shrink-0 mt-0.5" />
              <span>{benefit}</span>
            </div>
          ))}
        </div>

        {isPermanentlyDenied && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-300">
            Permission is currently disabled in system settings. Please tap &quot;Open Settings&quot; to allow it.
          </div>
        )}

        {/* Action Buttons */}
        <div className="pt-2 flex flex-col gap-2">
          {isPermanentlyDenied ? (
            <Button
              variant="primary"
              onClick={() => {
                openAppSettings();
                onCancel();
              }}
              className="w-full flex items-center justify-center gap-2"
            >
              <Gear className="w-4 h-4" />
              Open Settings
            </Button>
          ) : (
            <Button
              variant="primary"
              onClick={onConfirm}
              className="w-full"
            >
              Allow Permission
            </Button>
          )}

          <Button
            variant="ghost"
            onClick={onCancel}
            className="w-full text-[var(--color-text-secondary)]"
          >
            Not Now
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
};
