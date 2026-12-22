import { useContext } from 'react';
import { formatINR, getActiveCurrencySymbol } from '@/core/format/currency';
import { PrivacyContext } from './PrivacyContext';

const STORAGE_KEY_HIDE_AMOUNTS = 'spendsense_hide_amounts';
const DOTS = '\u2022\u2022\u2022\u2022';

export interface MoneyTextOptions {
  showDecimals?: boolean;
  compact?: boolean;
}

/** "Hide amounts" state for code outside React (toasts, engines). PrivacyProvider keeps this key current. */
export function areAmountsHidden(): boolean {
  try {
    const value = typeof localStorage === 'undefined' ? null : localStorage.getItem(STORAGE_KEY_HIDE_AMOUNTS);
    return value === '1' || value === 'true';
  } catch {
    return false;
  }
}

/** The currency symbol and dots, as <Money> shows them. */
export function maskedMoney(): string {
  return `${getActiveCurrencySymbol()}${DOTS}`;
}

/**
 * An amount as plain text that respects "Hide amounts". For places <Money> can't
 * go: toasts, aria-labels, placeholders, button text. Never use it for text the
 * user sends or saves (statements, reminders, exports).
 */
export function moneyText(amount: number, options: MoneyTextOptions = {}, hidden = areAmountsHidden()): string {
  return hidden ? maskedMoney() : formatINR(amount, options);
}

/** moneyText for components: re-renders when the setting or a peek changes. */
export function useMoneyText(): (amount: number, options?: MoneyTextOptions) => string {
  const privacy = useContext(PrivacyContext);
  const hidden = privacy ? privacy.isAmountsHidden && !privacy.isPeeking : false;
  return (amount, options) => moneyText(amount, options, hidden);
}
