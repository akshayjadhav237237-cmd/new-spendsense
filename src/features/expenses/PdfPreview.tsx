import React, { useEffect, useRef, useState } from 'react';
import { Receipt as ReceiptIcon } from '@/ui/icons';
import { logWarn } from '@/core/logging';

export interface PdfPreviewProps {
  /** Loads the PDF bytes. Called once per mount. */
  load: () => Promise<Blob>;
  /** Multiplies the fitted page width (1 = fit to screen). */
  zoom?: number;
}

type PdfState = { status: 'loading' } | { status: 'ready'; pages: number } | { status: 'error' };

const MAX_PAGES = 20;

/**
 * Renders a PDF receipt inside the app with pdf.js (bundled, works offline),
 * one canvas per page, fitted to the screen width.
 */
export const PdfPreview: React.FC<PdfPreviewProps> = ({ load, zoom = 1 }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<PdfState>({ status: 'loading' });
  const docRef = useRef<any>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [pdfjs, worker] = await Promise.all([
          import('pdfjs-dist/legacy/build/pdf.mjs'),
          import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
        ]);
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
        const blob = await load();
        const data = new Uint8Array(await blob.arrayBuffer());
        const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
        if (cancelled) {
          doc.destroy();
          return;
        }
        docRef.current = doc;
        setState({ status: 'ready', pages: Math.min(doc.numPages, MAX_PAGES) });
      } catch (err) {
        void logWarn('APP', '[PdfPreview] Could not open PDF:', { where: 'PdfPreview.PdfPreview' });
        if (!cancelled) setState({ status: 'error' });
      }
    })();
    return () => {
      cancelled = true;
      docRef.current?.destroy?.();
      docRef.current = null;
    };
  }, [load]);

  useEffect(() => {
    if (state.status !== 'ready' || !width || !docRef.current) return;
    let cancelled = false;
    const tasks: any[] = [];
    (async () => {
      const doc = docRef.current;
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      for (let i = 1; i <= state.pages; i++) {
        if (cancelled) return;
        const page = await doc.getPage(i);
        const base = page.getViewport({ scale: 1 });
        const cssWidth = width * zoom;
        const viewport = page.getViewport({ scale: (cssWidth / base.width) * dpr });
        const canvas = containerRef.current?.querySelector<HTMLCanvasElement>(`canvas[data-page="${i}"]`);
        if (!canvas) continue;
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${cssWidth}px`;
        canvas.style.height = `${viewport.height / dpr}px`;
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        const task = page.render({ canvasContext: ctx, viewport });
        tasks.push(task);
        try {
          await task.promise;
        } catch {
          // cancelled by a newer render
        }
      }
    })();
    return () => {
      cancelled = true;
      tasks.forEach((t) => t.cancel?.());
    };
  }, [state, width, zoom]);

  return (
    <div ref={containerRef} className="w-full">
      {state.status === 'loading' && (
        <div className="flex flex-col items-center gap-2 py-16 text-[var(--text-tertiary)]">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--accent)] border-t-transparent" />
          <span className="type-footnote">Opening PDF…</span>
        </div>
      )}
      {state.status === 'error' && (
        <div className="flex flex-col items-center gap-2 py-16 text-center">
          <ReceiptIcon size={28} weight="regular" className="text-[var(--text-tertiary)]" />
          <p className="type-subhead font-medium text-[var(--text-primary)]">Couldn't open this PDF</p>
          <p className="type-caption text-[var(--text-secondary)]">Tap Save to keep a copy in Downloads.</p>
        </div>
      )}
      {state.status === 'ready' && (
        <div className="flex flex-col items-start gap-3">
          {Array.from({ length: state.pages }, (_, i) => (
            <canvas
              key={i}
              data-page={i + 1}
              aria-label={`Page ${i + 1}`}
              className="rounded-[12px] border border-[var(--border-hairline)] bg-white shadow-sm"
            />
          ))}
        </div>
      )}
    </div>
  );
};

export default PdfPreview;
