/**
 * SpendSense v2 - Quick-Add Persistent Notification Settings Toggle
 * 
 * Allows users to enable or disable the persistent low-priority Android notification
 * for zero-latency expense logging from the notification shade.
 * Handles Android 13+ (API 33+) POST_NOTIFICATIONS permission check, request,
 * denial, and permanently-denied Settings fallback UX.
 * 
 * Liquid Glass styling with tokens and Phosphor icons.
 */

import React, { useState, useEffect, useCallback } from 'react';
import { Bell, Gear, WarningCircle } from '@/ui/icons';
import {
  QuickAddPlugin,
  NOTIFICATION_PREF_KEY,
  checkQuickAddNotificationPermission,
  requestQuickAddNotificationPermission,
  normalizeNotificationPermissionResult,
  type NotificationPermissionResult,
  type NotificationPermissionState,
} from './quickAddPlugin';
import type { QuickAddPluginInterface } from './types';
import { toast } from '../../ui/useToast';
import { Switch } from '../../ui/Switch';
import { attachQuickAddResumeListeners } from './useQuickAddDrainer';
import { logError } from '@/core/logging';

export interface QuickAddNotificationToggleProps {
  className?: string;
  initialEnabled?: boolean;
  onToggleChange?: (enabled: boolean) => void;
  plugin?: QuickAddPluginInterface;
  embedded?: boolean;
}

export interface QuickAddToggleFeedback {
  permissionState: NotificationPermissionState;
  permanentlyDenied: boolean;
  statusMessage: string | null;
  showOpenSettings: boolean;
}

export interface ExecuteToggleParams {
  currentEnabled: boolean;
  plugin?: QuickAddPluginInterface;
  persistPreference?: (enabled: boolean) => void;
  notifyToast?: {
    success: (msg: string) => void;
    info: (msg: string) => void;
    error: (msg: string) => void;
  };
}

export interface ExecuteToggleOutcome {
  enabled: boolean;
  permissionState: NotificationPermissionState;
  permanentlyDenied: boolean;
  statusMessage: string | null;
  action: 'enabled' | 'disabled' | 'permission_denied' | 'permanently_denied' | 'error';
}

function writeStoredPreference(enabled: boolean): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(NOTIFICATION_PREF_KEY, enabled ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }
}

/**
 * Derives user-facing permission feedback state from a normalized permission check result.
 */
export function deriveQuickAddPermissionFeedback(
  perm: NotificationPermissionResult
): QuickAddToggleFeedback {
  if (perm.notifications === 'granted' && perm.areNotificationsEnabled) {
    return {
      permissionState: 'granted',
      permanentlyDenied: false,
      statusMessage: null,
      showOpenSettings: false,
    };
  }

  if (perm.permanentlyDenied || (perm.notifications === 'denied' && !perm.areNotificationsEnabled)) {
    return {
      permissionState: 'denied',
      permanentlyDenied: true,
      statusMessage:
        'Notifications are blocked for SpendSense. Open Android Settings to allow notifications for Quick Add.',
      showOpenSettings: true,
    };
  }

  if (perm.notifications === 'prompt-with-rationale' || perm.notifications === 'denied') {
    return {
      permissionState: perm.notifications,
      permanentlyDenied: false,
      statusMessage:
        'Notification permission is required to pin Quick Add in your notification shade. Tap the toggle to allow.',
      showOpenSettings: false,
    };
  }

  return {
    permissionState: 'prompt',
    permanentlyDenied: false,
    statusMessage: null,
    showOpenSettings: false,
  };
}

/**
 * Orchestrates permission checks/requests and native toggle updates cleanly.
 */
export async function executeQuickAddNotificationToggle(
  params: ExecuteToggleParams
): Promise<ExecuteToggleOutcome> {
  const plugin = params.plugin ?? QuickAddPlugin;
  const persist = params.persistPreference ?? writeStoredPreference;
  const toastApi = params.notifyToast ?? toast;
  const nextState = !params.currentEnabled;

  try {
    if (!nextState) {
      const res = await plugin.togglePersistentNotification({ enabled: false });
      const finalState = res?.enabled ?? false;
      persist(finalState);
      if (!finalState) {
        toastApi.info('Quick Add disabled');
      }
      return {
        enabled: finalState,
        permissionState: 'granted',
        permanentlyDenied: false,
        statusMessage: null,
        action: 'disabled',
      };
    }

    // 1. Check current Android 13+ POST_NOTIFICATIONS permission before toggling ON
    let perm = await checkQuickAddNotificationPermission(plugin);

    if (perm.permanentlyDenied) {
      persist(false);
      const feedback = deriveQuickAddPermissionFeedback(perm);
      toastApi.error('Notifications are blocked. Open settings to enable.');
      return {
        enabled: false,
        permissionState: 'denied',
        permanentlyDenied: true,
        statusMessage: feedback.statusMessage,
        action: 'permanently_denied',
      };
    }

    // 2. Request runtime POST_NOTIFICATIONS permission if not yet granted
    if (perm.notifications !== 'granted') {
      perm = await requestQuickAddNotificationPermission(plugin);
      if (perm.notifications !== 'granted' || !perm.areNotificationsEnabled) {
        persist(false);
        const feedback = deriveQuickAddPermissionFeedback(perm);
        if (feedback.permanentlyDenied) {
          toastApi.error('Notification permission blocked. Open settings to enable.');
          return {
            enabled: false,
            permissionState: 'denied',
            permanentlyDenied: true,
            statusMessage: feedback.statusMessage,
            action: 'permanently_denied',
          };
        }
        toastApi.info('Notification permission is required for Quick Add');
        return {
          enabled: false,
          permissionState: feedback.permissionState,
          permanentlyDenied: false,
          statusMessage: feedback.statusMessage,
          action: 'permission_denied',
        };
      }
    }

    // 3. Permission is granted — ask native plugin to post persistent notification
    const res = await plugin.togglePersistentNotification({ enabled: true });
    const finalState = Boolean(res?.enabled);
    persist(finalState);

    if (finalState) {
      toastApi.success('Quick Add enabled');
      return {
        enabled: true,
        permissionState: 'granted',
        permanentlyDenied: false,
        statusMessage: null,
        action: 'enabled',
      };
    }

    // Native side refused (e.g. direct call without pre-check or OS settings disabled)
    const normalized = normalizeNotificationPermissionResult({
      notifications: (res as any)?.notifications ?? 'denied',
      permanentlyDenied: (res as any)?.permanentlyDenied ?? false,
      areNotificationsEnabled: (res as any)?.areNotificationsEnabled ?? false,
    });
    const feedback = deriveQuickAddPermissionFeedback(normalized);
    if (feedback.permanentlyDenied) {
      toastApi.error('Notifications are blocked. Open settings to enable.');
      return {
        enabled: false,
        permissionState: 'denied',
        permanentlyDenied: true,
        statusMessage: feedback.statusMessage,
        action: 'permanently_denied',
      };
    }
    toastApi.info('Notification permission is required for Quick Add');
    return {
      enabled: false,
      permissionState: feedback.permissionState,
      permanentlyDenied: false,
      statusMessage: feedback.statusMessage,
      action: 'permission_denied',
    };
  } catch (err) {
    void logError('PLUGIN_QUICKADD', err, { where: 'QuickAddNotificationToggle.executeQuickAddNotificationToggle' });
    toastApi.error("Couldn't update notification setting");
    return {
      enabled: params.currentEnabled,
      permissionState: 'prompt',
      permanentlyDenied: false,
      statusMessage: null,
      action: 'error',
    };
  }
}

export const QuickAddNotificationToggle: React.FC<QuickAddNotificationToggleProps> = ({
  className = '',
  initialEnabled,
  onToggleChange,
  plugin = QuickAddPlugin,
  embedded = false,
}) => {
  const [enabled, setEnabled] = useState<boolean>(() => {
    if (typeof initialEnabled === 'boolean') {
      return initialEnabled;
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const stored = window.localStorage.getItem(NOTIFICATION_PREF_KEY);
        if (stored !== null) {
          return stored === '1';
        }
      } catch {
        // ignore
      }
    }
    return false;
  });

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [permissionState, setPermissionState] = useState<NotificationPermissionState>('granted');
  const [permanentlyDenied, setPermanentlyDenied] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Sync initial state if prop changes
  useEffect(() => {
    if (typeof initialEnabled === 'boolean') {
      setEnabled(initialEnabled);
    }
  }, [initialEnabled]);

  const refreshPermissionStatus = useCallback(async () => {
    const perm = await checkQuickAddNotificationPermission(plugin);
    const feedback = deriveQuickAddPermissionFeedback(perm);
    setPermissionState(feedback.permissionState);
    setPermanentlyDenied(feedback.permanentlyDenied);

    if (perm.notifications !== 'granted' || !perm.areNotificationsEnabled) {
      setStatusMessage((prev) => feedback.statusMessage ?? prev);
      setEnabled((prevEnabled) => {
        if (prevEnabled) {
          writeStoredPreference(false);
          onToggleChange?.(false);
        }
        return false;
      });
    } else {
      setStatusMessage(null);
    }
  }, [plugin, onToggleChange]);

  // Check permission on mount and whenever returning from Android System Settings
  useEffect(() => {
    void refreshPermissionStatus();
    return attachQuickAddResumeListeners(() => {
      void refreshPermissionStatus();
    });
  }, [refreshPermissionStatus]);

  const handleToggle = useCallback(async () => {
    if (isLoading) return;
    setIsLoading(true);

    try {
      const outcome = await executeQuickAddNotificationToggle({
        currentEnabled: enabled,
        plugin,
      });

      setPermissionState(outcome.permissionState);
      setPermanentlyDenied(outcome.permanentlyDenied);
      setStatusMessage(outcome.statusMessage);

      if (outcome.action !== 'error') {
        const changed = outcome.enabled !== enabled;
        setEnabled(outcome.enabled);
        if (changed) {
          onToggleChange?.(outcome.enabled);
        }
      }
    } finally {
      setIsLoading(false);
    }
  }, [enabled, isLoading, onToggleChange, plugin]);

  const handleOpenSettings = useCallback(async () => {
    try {
      await plugin.openSettings();
    } catch (err) {
      void logError('PLUGIN_QUICKADD', err, { where: 'QuickAddNotificationToggle.QuickAddNotificationToggle' });
      toast.error("Couldn't open app settings");
    }
  }, [plugin]);

  const showBanner =
    permanentlyDenied ||
    permissionState === 'denied' ||
    Boolean(statusMessage);

  return (
    <div
      className={
        embedded
          ? `px-4 py-2 min-h-[56px] flex flex-col justify-center gap-3 transition-colors ${className}`
          : `p-3.5 rounded-[24px] glass-flat flex flex-col gap-3 transition-colors ${className}`
      }
    >
      <div className="flex items-center justify-between gap-3 min-w-0">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div
            className={
              embedded
                ? 'w-9 h-9 rounded-full bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center shrink-0'
                : 'w-9 h-9 rounded-[16px] bg-[var(--accent-subtle)] border border-[var(--border-hairline)] text-[var(--accent)] flex items-center justify-center shrink-0'
            }
          >
            <Bell size={20} weight={enabled ? 'fill' : 'regular'} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="type-subhead font-medium text-[var(--text-primary)] break-words leading-snug">
              Quick add from notifications
            </h3>
          </div>
        </div>

        <Switch
          checked={enabled}
          disabled={isLoading}
          onChange={handleToggle}
          ariaLabel="Toggle Quick Add notification"
        />
      </div>

      {showBanner && (
        <div
          role="alert"
          data-testid="quickadd-permission-banner"
          className="rounded-[16px] p-3 bg-[var(--accent-subtle)] border border-[var(--border-hairline)] flex items-start justify-between gap-3"
        >
          <div className="flex items-start gap-2 min-w-0">
            <WarningCircle size={16} className="text-[var(--accent)] shrink-0 mt-0.5" />
            <p className="type-caption text-[var(--text-secondary)] leading-relaxed">
              {statusMessage ||
                'Notification permission is required to pin Quick Add in your notification shade.'}
            </p>
          </div>
          {permanentlyDenied ? (
            <button
              type="button"
              onClick={handleOpenSettings}
              className="min-h-[44px] type-caption font-semibold px-2.5 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-foreground)] flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <Gear size={12} weight="bold" />
              Open settings
            </button>
          ) : (
            <button
              type="button"
              onClick={handleToggle}
              disabled={isLoading}
              className="min-h-[44px] type-caption font-semibold px-2.5 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-foreground)] shrink-0 cursor-pointer"
            >
              Allow
            </button>
          )}
        </div>
      )}
    </div>
  );
};
