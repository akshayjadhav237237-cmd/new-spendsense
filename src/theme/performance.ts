/**
 * SpendSense v2 - Performance & Capability Detection
 *
 * Responsibilities:
 * - Detect user preferences for reduced motion & reduced transparency.
 * - Detect system color scheme and listen for live changes.
 * - Heuristically & dynamically benchmark low-tier GPU/CPU devices to trigger lowPerfFallback.
 */

let cachedBenchmarkResult: boolean | null = null;
let benchmarkInProgress = false;

/**
 * Checks whether the user has requested reduced motion.
 */
export function detectReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * Checks whether the user has requested reduced transparency.
 */
export function detectReducedTransparency(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  try {
    return window.matchMedia('(prefers-reduced-transparency: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * Detects whether the operating system is currently in light or dark mode.
 */
export function detectSystemColorScheme(): 'light' | 'dark' {
  if (typeof window === 'undefined' || !window.matchMedia) return 'dark';
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'dark';
  }
}

/**
 * Heuristic check for low-end hardware (low core count, low device memory).
 */
export function detectHardwareLowPerf(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;

  // CPU cores check (<= 2 cores usually indicates low-end mobile devices)
  if (typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 2) {
    return true;
  }

  // Device memory check in Chrome/Android (<= 2GB)
  const nav = navigator as Navigator & { deviceMemory?: number };
  if (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 2) {
    return true;
  }

  return false;
}

/**
 * Quick non-blocking benchmark using requestAnimationFrame to measure frame budget.
 * Returns true if frame time consistently exceeds ~32ms (< 30 FPS).
 */
export function benchmarkFramePerformance(samples = 6): Promise<boolean> {
  if (cachedBenchmarkResult !== null) {
    return Promise.resolve(cachedBenchmarkResult);
  }

  if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
    return Promise.resolve(false);
  }

  if (benchmarkInProgress) {
    return Promise.resolve(detectHardwareLowPerf());
  }

  benchmarkInProgress = true;

  return new Promise((resolve) => {
    let frameCount = 0;
    let lastTime = performance.now();
    const deltas: number[] = [];

    const onFrame = (now: number) => {
      const delta = now - lastTime;
      deltas.push(delta);
      lastTime = now;
      frameCount++;

      if (frameCount < samples) {
        window.requestAnimationFrame(onFrame);
      } else {
        benchmarkInProgress = false;
        // Average frame delta excluding the first sample (warm-up)
        const validDeltas = deltas.slice(1);
        const avgDelta = validDeltas.reduce((acc, d) => acc + d, 0) / validDeltas.length;
        // If average frame delta is > 30ms (~ < 33 FPS) or hardware is low-end
        const isLowPerf = avgDelta > 30 || detectHardwareLowPerf();
        cachedBenchmarkResult = isLowPerf;
        resolve(isLowPerf);
      }
    };

    window.requestAnimationFrame(onFrame);
  });
}

/**
 * Initial fast synchronous evaluation of low-performance fallback.
 */
export function detectInitialLowPerf(): boolean {
  if (cachedBenchmarkResult !== null) {
    return cachedBenchmarkResult;
  }
  return detectHardwareLowPerf();
}

/**
 * Helper to safely bind media query change listeners across all browser versions.
 */
function safeListenMediaQuery(
  query: string,
  callback: (matches: boolean) => void
): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return () => {};
  }

  try {
    const mq = window.matchMedia(query);
    const listener = (e: MediaQueryListEvent | MediaQueryList) => {
      callback(e.matches);
    };

    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', listener);
      return () => mq.removeEventListener('change', listener);
    } else if (typeof (mq as any).addListener === 'function') {
      // Legacy WebKit / older browsers
      (mq as any).addListener(listener);
      return () => (mq as any).removeListener(listener);
    }
  } catch {
    // Media query listening not supported
  }

  return () => {};
}

/**
 * Subscribe to changes in the OS color scheme (light/dark).
 */
export function subscribeToSystemColorScheme(
  onChange: (scheme: 'light' | 'dark') => void
): () => void {
  return safeListenMediaQuery('(prefers-color-scheme: dark)', (isDark) => {
    onChange(isDark ? 'dark' : 'light');
  });
}

/**
 * Subscribe to changes in prefers-reduced-motion.
 */
export function subscribeToReducedMotion(
  onChange: (reduced: boolean) => void
): () => void {
  return safeListenMediaQuery('(prefers-reduced-motion: reduce)', onChange);
}

/**
 * Subscribe to changes in prefers-reduced-transparency.
 */
export function subscribeToReducedTransparency(
  onChange: (reduced: boolean) => void
): () => void {
  return safeListenMediaQuery('(prefers-reduced-transparency: reduce)', onChange);
}

/**
 * Collect all initial environment capabilities synchronously.
 */
export function getInitialCapabilities() {
  return {
    reducedMotion: detectReducedMotion(),
    reducedTransparency: detectReducedTransparency(),
    lowPerfFallback: detectInitialLowPerf(),
    systemScheme: detectSystemColorScheme(),
  };
}
