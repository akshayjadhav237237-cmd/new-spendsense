/**
 * SpendSense v2 - Backdrop-Filter Layer Budget Manager (W3-20)
 *
 * Responsibilities:
 * - Maintain a 60fps frame rate budget on mid-range and low-tier Android/mobile devices.
 * - Enforce a hard ceiling of at most 3 simultaneous active `backdrop-filter: blur(...)` surfaces.
 * - Dynamically rank surfaces by priority (critical overlay > sticky header/nav > primary card > subordinate).
 * - Auto-flatten subordinate/lower-priority cards to solid opaque/translucent fallback styles when budget is exceeded.
 * - React to hardware constraints (e.g. low CPU/GPU cores, <2GB device memory, or prefers-reduced-transparency).
 */

import { detectHardwareLowPerf, detectReducedTransparency } from '../../theme/performance';

export type SurfacePriority = 'critical' | 'nav' | 'card' | 'subordinate';

export const PRIORITY_WEIGHTS: Record<SurfacePriority, number> = {
  critical: 100, // Full modals, bottom sheets, active dialogs
  nav: 80,       // Sticky headers, persistent bottom navigation
  card: 50,      // Primary hero cards & summary metrics
  subordinate: 10 // List items, nested chips, secondary panels
};

export interface RegisteredSurface {
  id: string;
  priority: number;
  type: SurfacePriority;
  timestamp: number;
  metadata?: Record<string, unknown>;
}

export type BudgetChangeListener = (activeBlurs: Set<string>) => void;

export class BackdropBudgetManager {
  private static instance: BackdropBudgetManager | null = null;

  /** Maximum simultaneous blur surfaces permitted (0 in flat surface mode) */
  private maxAllowedBlur = 0;

  /** Active registered surfaces */
  private surfaces = new Map<string, RegisteredSurface>();

  /** Current set of surface IDs granted blur permission */
  private approvedBlurIds = new Set<string>();

  /** Change listeners for live reactive updates */
  private listeners = new Set<BudgetChangeListener>();

  /** Forced low performance / override flag */
  private isLowPerfHardware = false;

  private constructor() {
    this.initHardwareDetection();
  }

  public static getInstance(): BackdropBudgetManager {
    if (!BackdropBudgetManager.instance) {
      BackdropBudgetManager.instance = new BackdropBudgetManager();
    }
    return BackdropBudgetManager.instance;
  }

  private initHardwareDetection(): void {
    if (typeof window === 'undefined') return;

    try {
      const isLowPerf = detectHardwareLowPerf();
      const isReducedTrans = detectReducedTransparency();

      if (isLowPerf || isReducedTrans) {
        this.isLowPerfHardware = true;
        // Restrict budget strictly on low-perf devices to save GPU fill rate
        this.maxAllowedBlur = isReducedTrans ? 0 : 1;
        this.updateDocumentAttributes();
      }
    } catch {
      // Safe fallback if detection API unavailable
    }
  }

  /**
   * Set maximum simultaneous blur surfaces allowed (e.g., 3 for 60fps budget)
   */
  public setMaxAllowedBlur(limit: number): void {
    this.maxAllowedBlur = Math.max(0, limit);
    this.recompute();
  }

  /**
   * Get maximum simultaneous blur surfaces allowed
   */
  public getMaxAllowedBlur(): number {
    return this.maxAllowedBlur;
  }

  /**
   * Check if hardware was detected as low performance
   */
  public isHardwareConstrained(): boolean {
    return this.isLowPerfHardware;
  }

  /**
   * Register an active backdrop-filter surface.
   * Returns an unregister cleanup function.
   */
  public registerSurface(
    id: string,
    type: SurfacePriority = 'card',
    customWeight?: number
  ): () => void {
    const priority = customWeight ?? PRIORITY_WEIGHTS[type];
    this.surfaces.set(id, {
      id,
      priority,
      type,
      timestamp: Date.now(),
    });

    this.recompute();

    return () => {
      this.unregisterSurface(id);
    };
  }

  /**
   * Unregister a surface when it unmounts or becomes inactive.
   */
  public unregisterSurface(id: string): void {
    if (this.surfaces.delete(id)) {
      this.recompute();
    }
  }

  /**
   * Queries whether a specific surface is currently allowed to render backdrop-filter blur.
   */
  public canBlur(id: string): boolean {
    return this.approvedBlurIds.has(id);
  }

  /**
   * Returns current count of active surfaces rendering blur.
   */
  public getActiveBlurCount(): number {
    return this.approvedBlurIds.size;
  }

  /**
   * Returns all currently approved surface IDs.
   */
  public getApprovedBlurIds(): Set<string> {
    return new Set(this.approvedBlurIds);
  }

  /**
   * Subscribe to blur grant updates.
   */
  public subscribe(listener: BudgetChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Recompute approved blur surfaces based on priority and budget.
   */
  private recompute(): void {
    const previousApproved = new Set(this.approvedBlurIds);
    this.approvedBlurIds.clear();

    if (this.maxAllowedBlur > 0 && this.surfaces.size > 0) {
      // Sort surfaces by priority DESC, then by recency DESC (newer overlays take precedence)
      const sorted = Array.from(this.surfaces.values()).sort((a, b) => {
        if (b.priority !== a.priority) {
          return b.priority - a.priority;
        }
        return b.timestamp - a.timestamp;
      });

      // Grant blur up to maxAllowedBlur ceiling
      const allowed = sorted.slice(0, this.maxAllowedBlur);
      for (const surface of allowed) {
        this.approvedBlurIds.add(surface.id);
      }
    }

    this.updateDocumentAttributes();

    // Notify listeners if approved set changed
    let hasChanged = previousApproved.size !== this.approvedBlurIds.size;
    if (!hasChanged) {
      for (const id of this.approvedBlurIds) {
        if (!previousApproved.has(id)) {
          hasChanged = true;
          break;
        }
      }
    }

    if (hasChanged) {
      for (const listener of this.listeners) {
        listener(new Set(this.approvedBlurIds));
      }
    }
  }

  /**
   * Reflect state in root dataset attributes so CSS rules can instantaneously
   * auto-flatten subordinate surfaces without waiting for React re-render.
   */
  private updateDocumentAttributes(): void {
    if (typeof document === 'undefined') return;

    const root = document.documentElement;
    const shouldFlattenSubordinates =
      this.isLowPerfHardware || this.approvedBlurIds.size >= this.maxAllowedBlur;

    root.dataset.blurBudgetUsed = String(this.approvedBlurIds.size);
    root.dataset.subordinatesFlattened = String(shouldFlattenSubordinates);
  }
}

/** Global singleton instance */
export const backdropBudgetManager = BackdropBudgetManager.getInstance();
