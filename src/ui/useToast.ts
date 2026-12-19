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
  duration?: number; // ms, default 2000 (errors and toasts with a button: 3500)
  action?: ToastAction;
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
    toastCount += 1;
    const id = `toast-${Date.now()}-${toastCount}`;
    const newToast: ToastData = {
      id,
      message,
      title: options?.title,
      variant: options?.variant || 'info',
      duration: options?.duration ?? (options?.variant === 'error' || options?.action ? 3500 : 2000),
      action: options?.action,
    };
    toastsState = [newToast, ...toastsState].slice(0, 5); // limit visible stack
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
