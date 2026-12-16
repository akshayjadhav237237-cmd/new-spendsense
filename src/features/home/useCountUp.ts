/**
 * SpendSense v2.3.0 - useCountUp Hook (Static Instant Value)
 *
 * Returns target immediately so cached tab switches render monetary values
 * on frame 1 with zero recurring requestAnimationFrame React re-render overhead.
 */
export function useCountUp(
  target: number,
  _durationMs: number = 0,
  _options?: { disabled?: boolean }
): number {
  return target;
}
