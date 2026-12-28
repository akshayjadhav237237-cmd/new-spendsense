/**
 * SMS amounts in another currency ("USD 45.00 spent on...").
 *
 * They are never added on their own: 45 dollars is not 45 rupees. The inbox keeps the
 * currency in the payee text, "OPENAI (USD 45.00)", so the user sees it and types the
 * amount they were really charged.
 */

import { normalizeCurrency } from './parser/smsParser';
import type { ParsedSmsResult } from './parser/types';

const FOREIGN_SUFFIX = /\s*\(([A-Z]{3}) ([\d.]+)\)$/;

/** ISO code for the currency symbol picked in Settings. */
export function currencyCodeForSymbol(symbol: string | null | undefined): string {
  const s = (symbol || '').trim();
  if (!s) return 'INR';
  if (s === 'د.إ') return 'AED';
  return normalizeCurrency(s);
}

/** An SMS with no currency in it is taken as rupees: only Indian banks leave it out. */
export function isForeignAmount(parsed: Pick<ParsedSmsResult, 'currency'>, activeCurrency: string): boolean {
  return (parsed.currency ?? 'INR') !== activeCurrency;
}

export function withForeignLabel(merchant: string | null, amount: number, currency: string | null): string {
  return `${merchant || 'Payment'} (${currency ?? 'INR'} ${amount.toFixed(2)})`;
}

/** The currency of an inbox item that isn't in the app's currency, else null. */
export function foreignCurrencyOf(item: { merchant: string | null }): { code: string; payee: string } | null {
  const m = FOREIGN_SUFFIX.exec(item.merchant || '');
  if (!m) return null;
  return { code: m[1], payee: (item.merchant || '').replace(FOREIGN_SUFFIX, '') };
}
