import React from 'react';
import { AnimatePresence } from 'framer-motion';
import { useToast } from './useToast';
import { Toast } from './Toast';
import { cn } from './utils';

export interface ToastContainerProps {
  position?: 'top' | 'bottom';
  className?: string;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({
  position = 'top',
  className,
}) => {
  const { toasts, dismiss } = useToast();

  return (
    <div
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      data-toast-region="true"
      className={cn(
        'fixed left-0 right-0 z-[100] pointer-events-none flex flex-col items-center gap-2 px-4 max-w-[440px] mx-auto',
        position === 'top'
          ? 'top-[max(0.75rem,calc(var(--ss-inset-top,env(safe-area-inset-top,0px))+0.75rem))]'
          : 'bottom-[max(5rem,calc(var(--ss-inset-bottom,env(safe-area-inset-bottom,0px))+5rem))]',
        className
      )}
    >
      <AnimatePresence mode="popLayout">
        {toasts.map((item, index) => (
          <div key={item.id} className="max-w-full flex justify-center pointer-events-auto">
            <Toast
              toast={item}
              onDismiss={dismiss}
              index={index}
              total={toasts.length}
              position={position}
            />
          </div>
        ))}
      </AnimatePresence>
    </div>
  );
};
