import { useState, useEffect, useCallback } from 'react';

export type ToastVariant = 'success' | 'error' | 'info' | 'warning';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastData {
  id: string;
  message: string;
  title?: string;
  variant?: ToastVariant;
  duration?: number; // ms, default 1600 (errors and toasts with a button: 3000)
  action?: ToastAction;
  /** Goes up when the same message is shown again, restarting its timer instead of stacking. */
  repeat?: number;
}

export interface ToastOptions {
  title?: string;
  variant?: ToastVariant;
  duration?: number;
  action?: ToastAction;
}

type ToastListener = (toasts: ToastData[]) => void;

let toastsState: ToastData[] = [];
const listeners = new Set<ToastListener>();

function notify() {
  const current = [...toastsState];
  listeners.forEach((listener) => listener(current));
}

let toastCount = 0;

export const toast = {
  show: (message: string, options?: ToastOptions): string => {
    const variant = options?.variant || 'info';
    const duration = options?.duration ?? (variant === 'error' || options?.action ? 3000 : 1600);
    // Tapping the same button again doesn't pile up notices: the one on screen just stays a bit longer.
    const current = toastsState[0];
    if (current && current.message === message && current.variant === variant && current.title === options?.title) {
      toastsState = [{ ...current, duration, action: options?.action ?? current.action, repeat: (current.repeat ?? 0) + 1 }];
      notify();
      return current.id;
    }
    toastCount += 1;
    const id = `toast-${Date.now()}-${toastCount}`;
    // One notice at a time; a new one replaces the old.
    toastsState = [{ id, message, title: options?.title, variant, duration, action: options?.action, repeat: 0 }];
    notify();
    return id;
  },

  success: (message: string, options?: Omit<ToastOptions, 'variant'>): string => {
    return toast.show(message, { ...options, variant: 'success' });
  },

  error: (message: string, options?: Omit<ToastOptions, 'variant'>): string => {
    return toast.show(message, { ...options, variant: 'error' });
  },

  info: (message: string, options?: Omit<ToastOptions, 'variant'>): string => {
    return toast.show(message, { ...options, variant: 'info' });
  },

  warning: (message: string, options?: Omit<ToastOptions, 'variant'>): string => {
    return toast.show(message, { ...options, variant: 'warning' });
  },

  dismiss: (id: string): void => {
    toastsState = toastsState.filter((t) => t.id !== id);
    notify();
  },

  clearAll: (): void => {
    toastsState = [];
    notify();
  },
};

export function useToast() {
  const [toasts, setToasts] = useState<ToastData[]>(toastsState);

  useEffect(() => {
    const handleToastsChange = (newToasts: ToastData[]) => {
      setToasts(newToasts);
    };

    listeners.add(handleToastsChange);
    return () => {
      listeners.delete(handleToastsChange);
    };
  }, []);

  const dismiss = useCallback((id: string) => {
    toast.dismiss(id);
  }, []);

  return {
    toasts,
    toast,
    dismiss,
    success: toast.success,
    error: toast.error,
    info: toast.info,
    warning: toast.warning,
  };
}
