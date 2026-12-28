import { getActiveCurrencySymbol } from './currency';
import { maskedMoney } from '../privacy/moneyText';

/** Ready-made text as shown while "Hide amounts" is on. What gets sent or saved is never masked. */
export function hideAmountsInText(text: string): string {
  const symbol = getActiveCurrencySymbol().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`${symbol}\\s?\\d[\\d,]*(?:\\.\\d+)?`, 'g'), maskedMoney());
}
