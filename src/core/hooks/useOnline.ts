import { useEffect, useState, useCallback } from 'react';

export interface OnlineStatus {
  /**
   * Whether the device is currently online according to navigator.onLine and network events
   */
  isOnline: boolean;

  /**
   * Whether the app was previously offline during this session.
   * Guaranteed to be FALSE on initial load if the device starts online!
   */
  wasOffline: boolean;

  /**
   * Timestamp (epoch ms) of when the network status last changed, or null if it has never changed.
   * Guaranteed to be NULL on initial mount, preventing false banner triggers!
   */
  lastChanged: number | null;
}

/**
 * Checks the current online status synchronously (safe for SSR/Node)
 */
export function isOnlineNow(): boolean {
  if (typeof navigator === 'undefined') return true;
  return typeof navigator.onLine === 'boolean' ? navigator.onLine : true;
}

/**
 * React hook that monitors real online and offline network events.
 * 
 * Guarantees:
 * 1. Never triggers a false offline or "reconnected" banner on initial page load.
 * 2. Accurately updates when going offline or reconnecting.
 * 3. Re-validates network state on tab/app visibility change.
 * 
 * @returns {OnlineStatus} { isOnline, wasOffline, lastChanged }
 */
export function useOnline(): OnlineStatus & { resetWasOffline: () => void } {
  const [status, setStatus] = useState<OnlineStatus>(() => {
    const initialOnline = isOnlineNow();
    return {
      isOnline: initialOnline,
      // If the user starts online, wasOffline MUST be false to avoid false reconnect banners
      wasOffline: !initialOnline,
      // Initial mount has never changed
      lastChanged: null,
    };
  });

  const resetWasOffline = useCallback(() => {
    setStatus((prev) => ({
      ...prev,
      wasOffline: false,
    }));
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleOnline = () => {
      setStatus((prev) => {
        // If already marked online, ignore redundant event
        if (prev.isOnline) return prev;
        return {
          isOnline: true,
          wasOffline: true, // It was offline before this event
          lastChanged: Date.now(),
        };
      });
    };

    const handleOffline = () => {
      setStatus((prev) => {
        // If already marked offline, ignore redundant event
        if (!prev.isOnline) return prev;
        return {
          isOnline: false,
          wasOffline: true,
          lastChanged: Date.now(),
        };
      });
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        const currentOnline = isOnlineNow();
        setStatus((prev) => {
          if (prev.isOnline !== currentOnline) {
            return {
              isOnline: currentOnline,
              wasOffline: prev.wasOffline || !currentOnline,
              lastChanged: Date.now(),
            };
          }
          return prev;
        });
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  return {
    ...status,
    resetWasOffline,
  };
}
