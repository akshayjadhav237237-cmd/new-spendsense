import React from 'react';
import { BottomSheet } from '../../ui/BottomSheet';
import { Button } from '../../ui/button';
import { PERMISSION_RATIONALES, type AppPermissionName, openAppSettings } from './permissionHelper';
import { CheckCircle, Gear, Lock } from '@/ui/icons';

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
        <p className="type-body text-[var(--text-primary)] leading-relaxed">{info.description}</p>

        <ul className="glass-flat rounded-[24px] p-4 space-y-2.5">
          {info.benefits.map((benefit) => (
            <li key={benefit} className="flex items-start gap-2.5 type-subhead text-[var(--text-secondary)]">
              <CheckCircle size={18} className="text-[var(--text-tertiary)] shrink-0 mt-0.5" />
              <span>{benefit}</span>
            </li>
          ))}
        </ul>

        <p className="flex items-start gap-2.5 type-footnote text-[var(--text-secondary)] px-1">
          <Lock size={16} className="shrink-0 mt-0.5" />
          <span>{info.privacy}</span>
        </p>

        {isPermanentlyDenied && (
          <p className="type-footnote text-[var(--text-secondary)] px-1">
            It's turned off in Android settings. Tap Open settings, then Permissions.
          </p>
        )}

        <div className="pt-2 flex flex-col gap-2">
          {isPermanentlyDenied ? (
            <Button
              variant="primary"
              onClick={() => {
                openAppSettings();
                onCancel();
              }}
              className="w-full min-h-[48px] flex items-center justify-center gap-2"
            >
              <Gear className="w-4 h-4" />
              Open settings
            </Button>
          ) : (
            <Button variant="primary" onClick={onConfirm} className="w-full min-h-[48px]">
              Continue
            </Button>
          )}
          <Button variant="ghost" onClick={onCancel} className="w-full min-h-[44px]">
            Not now
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
};
