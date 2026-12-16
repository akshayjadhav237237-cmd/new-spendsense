/**
 * SpendSense v2 - Currency Formatter & Extreme Boundary Handler
 * Covers orders of magnitude: ₹10, ₹1,000, ₹1,00,000, ₹1,00,00,000, and colossal numbers (1e12).
 * Handles extreme inputs: 0, negative (-500), microscopic decimals (0.0001), 10+ decimals.
 */

export const CURRENCY_SYMBOL = '₹';
export const LOCALE_IN = 'en-IN';
export const CURRENCY_CODE = 'INR';

export const THOUSAND = 1_000;
export const LAKH = 100_000;
export const CRORE = 10_000_000;
export const KHARAB = 1_000_000_000_000; // 1e12, 100,000 Crore

export interface CurrencyFormatOptions {
  showDecimals?: boolean;
  compact?: boolean;
  signDisplay?: 'auto' | 'never' | 'always';
  accounting?: boolean;
  maxFractionDigits?: number;
  minFractionDigits?: number;
}

/**
 * Format a number as Indian Rupee (₹) with en-IN numbering grouping.
 * Handles extreme boundary values without crash, precision loss, or NaN.
 */
export function formatCurrencyINR(amount: number, options: CurrencyFormatOptions = {}): string {
  if (!Number.isFinite(amount) || Number.isNaN(amount)) {
    return `${CURRENCY_SYMBOL}0.00`;
  }

  const {
    showDecimals = true,
    compact = false,
    signDisplay = 'auto',
    accounting = false,
  } = options;

  const isNegative = amount < 0;
  const absAmount = Math.abs(amount);

  // Compact Mode: ₹45K, ₹1.5L, ₹2.4Cr, ₹10,000Cr (for 1e12)
  if (compact) {
    let divisor = 1;
    let suffix = '';

    if (absAmount >= CRORE) {
      divisor = CRORE;
      suffix = 'Cr';
    } else if (absAmount >= LAKH) {
      divisor = LAKH;
      suffix = 'L';
    } else if (absAmount >= THOUSAND) {
      divisor = THOUSAND;
      suffix = 'K';
    }

    const value = absAmount / divisor;
    let formattedNumber: string;

    if (options.showDecimals === false) {
      formattedNumber = Math.round(value).toLocaleString(LOCALE_IN);
    } else if (options.showDecimals === true) {
      formattedNumber = value.toLocaleString(LOCALE_IN, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    } else {
      // Smart decimals: up to 2 decimal places, omit trailing zero
      const rounded = Number(value.toFixed(2));
      formattedNumber = rounded.toLocaleString(LOCALE_IN, {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      });
    }

    const core = `${CURRENCY_SYMBOL}${formattedNumber}${suffix}`;

    if (isNegative) {
      if (accounting) return `(${core})`;
      if (signDisplay === 'never') return core;
      return `-${core}`;
    }

    if (signDisplay === 'always' && amount > 0) {
      return `+${core}`;
    }

    return core;
  }

  // Standard Mode: ₹1,00,000.00
  const minDigits = options.minFractionDigits ?? (showDecimals ? 2 : 0);
  const maxDigits = options.maxFractionDigits ?? (showDecimals ? 2 : 0);

  // Round to maxFractionDigits to avoid floating point anomalies (e.g. 0.0001 -> 0.00)
  const factor = Math.pow(10, maxDigits);
  const roundedAbs = Math.round(absAmount * factor) / factor;

  const formatted = roundedAbs.toLocaleString(LOCALE_IN, {
    minimumFractionDigits: minDigits,
    maximumFractionDigits: maxDigits,
  });

  if (accounting && isNegative) {
    return `(${CURRENCY_SYMBOL}${formatted})`;
  }

  if (isNegative) {
    if (signDisplay === 'never') return `${CURRENCY_SYMBOL}${formatted}`;
    return `-${CURRENCY_SYMBOL}${formatted}`;
  }

  if (signDisplay === 'always' && amount > 0) {
    return `+${CURRENCY_SYMBOL}${formatted}`;
  }

  return `${CURRENCY_SYMBOL}${formatted}`;
}

/**
 * Safely parses any currency string representation into a clean numeric value.
 */
export function parseCurrencyINR(value: string | number | null | undefined): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) && !Number.isNaN(value) ? value : 0;
  }

  if (!value || typeof value !== 'string') {
    return 0;
  }

  let s = value.trim();
  if (!s) return 0;

  let isNegative = false;

  // Accounting parenthesis: (₹500)
  if (s.startsWith('(') && s.endsWith(')')) {
    isNegative = true;
    s = s.slice(1, -1).trim();
  } else if (s.startsWith('-')) {
    isNegative = true;
    s = s.slice(1).trim();
  }

  s = s.replace(/^[₹\s]+/, '');
  if (s.startsWith('-')) {
    isNegative = true;
    s = s.slice(1).trim();
  } else if (s.startsWith('+')) {
    s = s.slice(1).trim();
  }

  s = s
    .replace(/[₹\s,]/g, '')
    .replace(/INR/gi, '')
    .replace(/Rs\.?/gi, '')
    .trim();

  if (!s) return 0;

  // Suffix multipliers: K, L, Lac, Lakh, Cr, Crore, Kharab
  let multiplier = 1;
  const suffixMatch = s.match(/^([\d.]+)\s*(kharabs?|cr(?:ores?)?|l(?:akhs?|acs?)?|k(?:ilo)?)$/i);

  if (suffixMatch) {
    const numPart = suffixMatch[1];
    const unit = suffixMatch[2].toLowerCase();

    if (unit.startsWith('kharab')) {
      multiplier = KHARAB;
    } else if (unit.startsWith('cr')) {
      multiplier = CRORE;
    } else if (unit.startsWith('l')) {
      multiplier = LAKH;
    } else if (unit.startsWith('k')) {
      multiplier = THOUSAND;
    }

    s = numPart;
  }

  const parsed = parseFloat(s);
  if (Number.isNaN(parsed) || !Number.isFinite(parsed)) return 0;

  const result = parsed * multiplier;
  return isNegative ? -Math.abs(result) : result;
}
