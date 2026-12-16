/**
 * SpendSense v2.2.0 - Home Screen Liquid Glass Styles
 *
 * Implements strict Apple iOS 26 / Tahoe liquid glass styling:
 * - glass-card utility with concentric 24px corner radius
 * - Hairline border via var(--border-hairline)
 * - Zero hardcoded color literals
 */

export const GLASS_CARD_BASE_CLASS =
  'bg-[var(--bg-surface)] relative overflow-hidden rounded-[24px] border border-[var(--border-hairline)] transition-colors duration-150';

export const GLASS_CARD_INTERACTIVE_CLASS =
  'hover:border-[var(--border-subtle)] cursor-pointer select-none';

export const GLASS_INNER_HIGHLIGHT_STYLE: { boxShadow?: string } = {};
