import { CURRENCY_SYMBOL } from '@/core/format/currency';

/** A wallet's balance in its own currency, with the minus before the symbol. */
export function formatSignedBalance(balance: number, currency: string): string {
  const digits = Math.abs(balance).toLocaleString(currency === CURRENCY_SYMBOL ? 'en-IN' : 'en-US'); // money-ok: grouping only
  return `${balance < 0 ? '-' : ''}${currency}${digits}`;
}
