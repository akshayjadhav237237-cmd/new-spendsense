/**
 * SpendSense v2 - Code Splitting & Lazy-Loaded Route/Modal Helpers (W3-20)
 *
 * Implements React lazy loading with preloading capabilities for heavyweight modals:
 * - OCR Scanner (tesseract / camera bundle)
 * - Statement Exporter (PDF engine / chart canvas)
 * - Voice Entry Modal (audio analysis / recognition)
 * - Weekly Recap & Badge Shelf Modals
 */

import React, { lazy, Suspense, ComponentType } from 'react';
import { CircleNotch } from '../../ui/icons';
import type { ScanReceiptModalProps } from '../../features/ocr';
import type { BorrowerStatementModalProps } from '../../features/statement';
import type { VoiceEntryModalProps } from '../../features/voice';
import type { WeeklyRecapModalProps } from '../../features/recap';

export interface PreloadableComponent<TProps> extends React.FC<TProps> {
  preload: () => Promise<any>;
}

/**
 * Accessible, lightweight skeleton/spinner fallback while heavyweight modal chunk streams in
 */
export const ModalLoadingFallback: React.FC<{ label?: string }> = ({
  label = 'Loading feature...',
}) => (
  <div
    role="status"
    aria-live="polite"
    className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 select-none"
  >
    <div className="flex flex-col items-center gap-3 p-5 rounded-[24px] bg-card border border-border">
      <CircleNotch className="w-6 h-6 animate-spin text-primary" />
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
    </div>
  </div>
);

/**
 * Creates a lazy-loaded component with automatic Suspense boundary and optional manual preload.
 */
export function createLazyModal<TProps extends object>(
  importer: () => Promise<{ default: ComponentType<TProps> } | any>,
  fallbackLabel = 'Loading dialog...'
): PreloadableComponent<TProps> {
  let cachedPromise: Promise<any> | null = null;

  const preload = () => {
    if (!cachedPromise) {
      cachedPromise = importer().then((module) => {
        if (module && module.default) {
          return module;
        }
        // If named export matches or first component in module
        const firstExport = Object.values(module).find(
          (exp) => typeof exp === 'function'
        );
        return { default: firstExport as ComponentType<TProps> };
      });
    }
    return cachedPromise;
  };

  const LazyComponent = lazy(preload);

  const WrappedComponent: React.FC<TProps> = (props) => (
    <Suspense fallback={<ModalLoadingFallback label={fallbackLabel} />}>
      <LazyComponent {...props} />
    </Suspense>
  );

  (WrappedComponent as PreloadableComponent<TProps>).preload = preload;

  return WrappedComponent as PreloadableComponent<TProps>;
}

/**
 * Lazy OCR Receipt Scanner Modal
 * Heavyweights: Camera capture, canvas operations, image preprocessing
 */
export const LazyScanReceiptModal = createLazyModal<ScanReceiptModalProps>(
  () =>
    import('../../features/ocr/ScanReceiptModal').then((m) => ({
      default: m.ScanReceiptModal,
    })),
  'Opening Receipt Scanner...'
);

/**
 * Lazy Borrower Statement Exporter Modal
 * Heavyweights: Statement table, PDF generation, canvas graph
 */
export const LazyBorrowerStatementModal = createLazyModal<BorrowerStatementModalProps>(
  () =>
    import('../../features/statement/BorrowerStatementModal').then((m) => ({
      default: m.BorrowerStatementModal,
    })),
  'Preparing Statement...'
);

/**
 * Lazy Voice Entry Modal
 * Heavyweights: MediaRecorder, live audio waveform, speech parsing
 */
export const LazyVoiceEntryModal = createLazyModal<VoiceEntryModalProps>(
  () =>
    import('../../features/voice/VoiceEntryModal').then((m) => ({
      default: m.VoiceEntryModal,
    })),
  'Starting Voice Assistant...'
);

/**
 * Lazy Weekly Recap Modal
 */
export const LazyWeeklyRecapModal = createLazyModal<WeeklyRecapModalProps>(
  () =>
    import('../../features/recap/WeeklyRecapModal').then((m) => ({
      default: m.WeeklyRecapModal,
    })),
  'Loading Weekly Recap...'
);

/**
 * Route-level lazy loading helper for secondary tabs/screens
 */
export function lazyLoadRoute<TProps extends object>(
  importer: () => Promise<{ default: ComponentType<TProps> } | any>,
  fallback?: React.ReactNode
): PreloadableComponent<TProps> {
  const LazyRoute = lazy(importer);

  const RouteWrapper: React.FC<TProps> = (props) => (
    <Suspense
      fallback={
        fallback || (
          <div className="flex-1 flex items-center justify-center p-8">
            <CircleNotch className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        )
      }
    >
      <LazyRoute {...props} />
    </Suspense>
  );

  (RouteWrapper as PreloadableComponent<TProps>).preload = importer;

  return RouteWrapper as PreloadableComponent<TProps>;
}
