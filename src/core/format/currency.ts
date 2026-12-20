/**
 * Indian Currency & Number Formatting Helpers for SpendSense v2
 * Standard: Indian numbering system (Lakhs, Crores) with ₹ (INR, en-IN)
 */

export const CURRENCY_SYMBOL = '₹';
export const LOCALE_IN = 'en-IN';
export const CURRENCY_CODE = 'INR';

export const LAKH = 100_000;
export const CRORE = 10_000_000;

const NF_TWO = new Intl.NumberFormat(LOCALE_IN, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const NF_ZERO = new Intl.NumberFormat(LOCALE_IN, { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const NF_SMART = new Intl.NumberFormat(LOCALE_IN, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const NF_TWO_INTL = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const NF_ZERO_INTL = new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const NF_SMART_INTL = new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

/**
 * The currency picked in Settings. ₹ keeps lakh/crore grouping (1,00,000 and 1.5L);
 * any other symbol uses thousands grouping (100,000 and 1.5M).
 */
let activeSymbol: string = CURRENCY_SYMBOL;
export function setActiveCurrencySymbol(symbol: string | null | undefined): boolean {
  const next = (symbol || '').trim() || CURRENCY_SYMBOL;
  if (next === activeSymbol) return false;
  activeSymbol = next;
  return true;
}
export function getActiveCurrencySymbol(): string {
  return activeSymbol;
}

const NF_CUSTOM_CACHE = new Map<string, Intl.NumberFormat>();
function getCachedNumberFormat(minDigits?: number, maxDigits?: number): Intl.NumberFormat {
  if (minDigits === undefined && maxDigits === undefined) return NF_SMART;
  if (minDigits === 2 && maxDigits === 2) return NF_TWO;
  if (minDigits === 0 && maxDigits === 0) return NF_ZERO;
  const key = `${minDigits ?? ''}:${maxDigits ?? ''}`;
  let fmt = NF_CUSTOM_CACHE.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat(LOCALE_IN, {
      ...(minDigits !== undefined ? { minimumFractionDigits: minDigits } : {}),
      ...(maxDigits !== undefined ? { maximumFractionDigits: maxDigits } : {}),
    });
    NF_CUSTOM_CACHE.set(key, fmt);
  }
  return fmt;
}

export interface FormatINROptions {
  /**
   * Whether to show decimal places (.00 or .XX).
   * - true: always 2 decimal places (e.g. ₹1,00,000.00)
   * - false: 0 decimal places (e.g. ₹1,00,000)
   * - undefined: defaults to true for standard format, or smart decimals for compact mode
   */
  showDecimals?: boolean;

  /**
   * Compact format with Indian suffixes:
   * - < 1,000: ₹950
   * - >= 1,000 and < 1 Lakh: ₹45K
   * - >= 1 Lakh and < 1 Crore: ₹1.5L
   * - >= 1 Crore: ₹2.4Cr
   */
  compact?: boolean;

  /**
   * Sign display behavior:
   * - 'auto': minus sign for negative numbers, nothing for positive (-₹500, ₹500)
   * - 'always': always show sign (+₹500, -₹500)
   * - 'never': never show sign (₹500 for both)
   */
  signDisplay?: 'auto' | 'never' | 'always';

  /**
   * Accounting style for negative numbers: (₹500) instead of -₹500
   */
  accounting?: boolean;
}

/**
 * Format a number as Indian Rupee (₹) with proper Indian grouping (thousands, lakhs, crores)
 * 
 * @example
 * formatINR(100000) => "₹1,00,000.00"
 * formatINR(1234567.89) => "₹12,34,567.89"
 * formatINR(100000, { showDecimals: false }) => "₹1,00,000"
 * formatINR(45000, { compact: true }) => "₹45K"
 * formatINR(150000, { compact: true }) => "₹1.5L"
 * formatINR(24000000, { compact: true }) => "₹2.4Cr"
 * formatINR(-500) => "-₹500.00"
 * formatINR(-500, { accounting: true, showDecimals: false }) => "(₹500)"
 */
export function formatINR(amount: number, options: FormatINROptions = {}): string {
  if (!Number.isFinite(amount)) {
    return `${activeSymbol}0`;
  }

  const {
    showDecimals = true,
    compact = false,
    signDisplay = 'auto',
    accounting = false,
  } = options;

  const sym = activeSymbol;
  const indian = sym === CURRENCY_SYMBOL;
  const isNegative = amount < 0;
  const absAmount = Math.abs(amount);

  // Compact Mode: ₹45K, ₹1.5L, ₹2.4Cr
  if (compact) {
    let divisor = 1;
    let suffix = '';

    if (!indian && absAmount >= 1_000_000_000) {
      divisor = 1_000_000_000;
      suffix = 'B';
    } else if (!indian && absAmount >= 1_000_000) {
      divisor = 1_000_000;
      suffix = 'M';
    } else if (indian && absAmount >= CRORE) {
      divisor = CRORE;
      suffix = 'Cr';
    } else if (indian && absAmount >= LAKH) {
      divisor = LAKH;
      suffix = 'L';
    } else if (absAmount >= 1_000) {
      divisor = 1_000;
      suffix = 'K';
    }

    const value = absAmount / divisor;
    let formattedNumber: string;

    if (options.showDecimals === false) {
      formattedNumber = Math.round(value).toString();
    } else if (options.showDecimals === true) {
      formattedNumber = (indian ? NF_TWO : NF_TWO_INTL).format(value);
    } else {
      // Smart decimals: up to 2 decimal places, trimming trailing zeros (e.g. 1.5 instead of 1.50, 45 instead of 45.00)
      const rounded = Number(value.toFixed(2));
      formattedNumber = (indian ? NF_SMART : NF_SMART_INTL).format(rounded);
    }

    const core = `${sym}${formattedNumber}${suffix}`;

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

  // Standard Mode: ₹1,00,000.00 or ₹1,00,000
  const nf = indian ? (showDecimals ? NF_TWO : NF_ZERO) : showDecimals ? NF_TWO_INTL : NF_ZERO_INTL;
  const formatted = nf.format(absAmount);

  if (accounting && isNegative) {
    return `(${sym}${formatted})`;
  }

  if (isNegative) {
    if (signDisplay === 'never') return `${sym}${formatted}`;
    return `-${sym}${formatted}`;
  }

  if (signDisplay === 'always' && amount > 0) {
    return `+${sym}${formatted}`;
  }

  return `${sym}${formatted}`;
}

/**
 * Safely parses Indian Rupee (₹) strings, handling commas, ₹ symbol, negative signs,
 * parentheses, and Indian suffixes (k, l, lac, lakh, cr, crore).
 * 
 * @example
 * parseINR("₹1,00,000.00") => 100000
 * parseINR("₹12,34,567.89") => 1234567.89
 * parseINR("₹45K") => 45000
 * parseINR("₹1.5L") => 150000
 * parseINR("₹2.4Cr") => 24000000
 * parseINR("-₹500") => -500
 * parseINR("(₹500)") => -500
 * parseINR("") => 0
 */
export function parseINR(value: string | number | null | undefined): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }

  if (!value || typeof value !== 'string') {
    return 0;
  }

  let s = value.trim();
  if (!s) return 0;

  let isNegative = false;

  // Accounting parenthesis: (₹500) or (500)
  if (s.startsWith('(') && s.endsWith(')')) {
    isNegative = true;
    s = s.slice(1, -1).trim();
  } else if (s.startsWith('-')) {
    isNegative = true;
    s = s.slice(1).trim();
  }

  // Handle leading currency symbol or minus after currency (e.g. ₹-500)
  s = s.replace(/^[₹\s]+/, '');
  if (s.startsWith('-')) {
    isNegative = true;
    s = s.slice(1).trim();
  } else if (s.startsWith('+')) {
    s = s.slice(1).trim();
  }

  // Remove currency names, symbols, and comma separators
  s = s
    .replace(/[₹\s,]/g, '')
    .replace(/INR/gi, '')
    .replace(/Rs\.?/gi, '')
    .trim();

  if (!s) return 0;

  // Parse suffix multiplier: K, L / Lakh / Lac, Cr / Crore
  let multiplier = 1;
  const suffixMatch = s.match(/^([\d.]+)\s*(cr(?:ores?)?|l(?:akhs?|acs?)?|k(?:ilo)?)$/i);

  if (suffixMatch) {
    const numPart = suffixMatch[1];
    const unit = suffixMatch[2].toLowerCase();

    if (unit.startsWith('cr')) {
      multiplier = CRORE;
    } else if (unit.startsWith('l')) {
      multiplier = LAKH;
    } else if (unit.startsWith('k')) {
      multiplier = 1_000;
    }

    s = numPart;
  }

  const parsed = parseFloat(s);
  if (isNaN(parsed)) return 0;

  const result = parsed * multiplier;
  return isNegative ? -Math.abs(result) : result;
}

/**
 * Format a number as a percentage string
 * 
 * @example
 * formatPercentage(45.2) => "45.2%"
 * formatPercentage(45) => "45%"
 * formatPercentage(45.256, 2) => "45.26%"
 */
export function formatPercentage(value: number, decimals?: number): string {
  if (!Number.isFinite(value)) {
    return '0%';
  }

  if (decimals !== undefined) {
    return `${value.toFixed(decimals)}%`;
  }

  // Default: if integer show whole, otherwise show up to 1 decimal place
  const dec = Number.isInteger(value) ? 0 : 1;
  return `${value.toFixed(dec)}%`;
}

/**
 * Format raw number with Indian numbering grouping (without currency symbol)
 * 
 * @example
 * formatIndianNumber(1234567) => "12,34,567"
 */
export function formatIndianNumber(
  value: number,
  options?: { minimumFractionDigits?: number; maximumFractionDigits?: number }
): string {
  if (!Number.isFinite(value)) return '0';
  return getCachedNumberFormat(options?.minimumFractionDigits, options?.maximumFractionDigits).format(value);
}
