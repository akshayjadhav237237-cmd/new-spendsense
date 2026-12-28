/**
 * SpendSense v2 - Expense Input & Edge Case Validation Engine
 * Handles amounts (0, negative, microscopic decimals, 10+ decimals, colossal values),
 * notes (emoji-only, RTL, 60+ chars, 500+ chars), categories, accounts, and dates.
 */

import { getActiveCurrencySymbol } from '../../core/format/currency';
import {
  formatReason,
  formatLongNote,
  isEmojiOnly,
  isRTL,
  normalizePhoneNumber,
  isValidPhoneNumber,
  sanitizeBorrowerName,
} from '../../core/formatters';

export { formatLongNote };

export const MIN_EXPENSE_AMOUNT = 0.01;
export const MAX_EXPENSE_AMOUNT = 999_999_999_999; // 999.99 Billion / ~1 Lakh Crore
export const MAX_REASON_LENGTH = 60;
export const MAX_NOTE_LENGTH = 500;
export const MAX_BORROWER_NAME_LENGTH = 100;

export interface AmountValidationResult {
  isValid: boolean;
  parsedAmount: number;
  error?: string;
}

export interface NoteValidationResult {
  isValid: boolean;
  sanitizedNote: string;
  isEmoji: boolean;
  isRtlText: boolean;
  error?: string;
}

export interface DateValidationResult {
  isValid: boolean;
  timestamp: number;
  error?: string;
}

export interface BorrowerValidationResult {
  isValid: boolean;
  name: string;
  phone?: string | null;
  errors: {
    name?: string;
    phone?: string;
  };
}

export interface ExpenseValidationErrors {
  amount?: string;
  category?: string;
  account?: string;
  date?: string;
  note?: string;
}

export interface ExpenseValidationResult {
  isValid: boolean;
  errors: ExpenseValidationErrors;
  sanitizedData?: {
    amount: number;
    categoryId: string;
    accountId: string;
    date: number;
    note: string | null;
  };
}

/**
 * Validates expense amount input.
 * Edge cases:
 * - 0: invalid ("Amount must be greater than ₹0")
 * - negative (-500): invalid ("Amount cannot be negative")
 * - microscopic decimals (0.0001): rounded to 2 decimals -> 0.00 -> invalid (< ₹0.01)
 * - 10+ decimals (12.3456789012): rounded to 2 decimal places -> 12.35 (valid)
 * - colossal values: valid up to 999,999,999,999; above that rejected as exceeding maximum limit
 * - NaN / non-finite: invalid
 */
export function validateExpenseAmount(amount: any): AmountValidationResult {
  if (amount === null || amount === undefined || amount === '') {
    return {
      isValid: false,
      parsedAmount: 0,
      error: 'Please enter an amount',
    };
  }

  const num = typeof amount === 'number' ? amount : parseFloat(String(amount).replace(/,/g, ''));

  if (Number.isNaN(num) || !Number.isFinite(num)) {
    return {
      isValid: false,
      parsedAmount: 0,
      error: 'Please enter a valid numeric amount',
    };
  }

  if (num < 0) {
    return {
      isValid: false,
      parsedAmount: num,
      error: 'Amount cannot be negative',
    };
  }

  if (num === 0) {
    return {
      isValid: false,
      parsedAmount: 0,
      error: `Please enter an amount greater than ${getActiveCurrencySymbol()}0`,
    };
  }

  // Round to 2 decimal places (paise)
  const rounded = Math.round(num * 100) / 100;

  if (rounded < MIN_EXPENSE_AMOUNT) {
    return {
      isValid: false,
      parsedAmount: rounded,
      error: `Minimum transaction amount is ${getActiveCurrencySymbol()}${MIN_EXPENSE_AMOUNT.toFixed(2)}`,
    };
  }

  if (rounded > MAX_EXPENSE_AMOUNT) {
    return {
      isValid: false,
      parsedAmount: rounded,
      error: `Amount exceeds maximum allowable limit of ${getActiveCurrencySymbol()}999,999,999,999`,
    };
  }

  return {
    isValid: true,
    parsedAmount: rounded,
  };
}

/**
 * Validates expense note / description.
 * Preserves emoji-only descriptions ("🍕🍔🎉") and RTL text (Arabic/Hebrew).
 * Enforces 60-character maximum limit.
 */
export function validateExpenseNote(
  note: string | null | undefined,
  maxLength: number = MAX_REASON_LENGTH
): NoteValidationResult {
  if (!note || typeof note !== 'string') {
    return {
      isValid: true,
      sanitizedNote: '',
      isEmoji: false,
      isRtlText: false,
    };
  }

  const trimmed = note.trim();
  const charCount = Array.from(trimmed).length;
  const isEmoji = isEmojiOnly(trimmed);
  const isRtlText = isRTL(trimmed);

  if (charCount > maxLength) {
    return {
      isValid: false,
      sanitizedNote: formatReason(trimmed, maxLength),
      isEmoji,
      isRtlText,
      error: `Note cannot exceed ${maxLength} characters (currently ${charCount})`,
    };
  }

  return {
    isValid: true,
    sanitizedNote: trimmed,
    isEmoji,
    isRtlText,
  };
}

/**
 * Validates expense date. Disallows future dates by default.
 */
export function validateExpenseDate(
  dateInput: any,
  options?: { allowFuture?: boolean; referenceDate?: Date }
): DateValidationResult {
  const ref = options?.referenceDate || new Date();
  const allowFuture = options?.allowFuture ?? false;

  let d: Date;
  if (dateInput instanceof Date) {
    d = dateInput;
  } else if (typeof dateInput === 'number') {
    d = new Date(dateInput);
  } else if (typeof dateInput === 'string') {
    const parts = dateInput.trim().split('-');
    if (parts.length === 3) {
      const year = Number(parts[0]);
      const month = Number(parts[1]) - 1;
      const day = Number(parts[2]);
      d = new Date(year, month, day, 12, 0, 0);
    } else {
      d = new Date(dateInput);
    }
  } else {
    return {
      isValid: false,
      timestamp: Date.now(),
      error: 'Invalid date provided',
    };
  }

  if (Number.isNaN(d.getTime())) {
    return {
      isValid: false,
      timestamp: Date.now(),
      error: 'Invalid date format',
    };
  }

  // End of reference day for future check
  const endOfRefDay = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate(), 23, 59, 59, 999).getTime();

  if (!allowFuture && d.getTime() > endOfRefDay) {
    return {
      isValid: false,
      timestamp: d.getTime(),
      error: 'Expense date cannot be in the future',
    };
  }

  return {
    isValid: true,
    timestamp: d.getTime(),
  };
}

/**
 * Validates borrower contact details.
 */
export function validateBorrowerInput(
  name: string | null | undefined,
  phone?: string | null | undefined
): BorrowerValidationResult {
  const errors: { name?: string; phone?: string } = {};

  if (!name || typeof name !== 'string' || !name.trim()) {
    errors.name = 'Borrower name is required';
  }

  const sanitizedName = sanitizeBorrowerName(name, MAX_BORROWER_NAME_LENGTH);
  const normalizedPhone = phone ? normalizePhoneNumber(phone) : null;

  if (phone && phone.trim() && !isValidPhoneNumber(phone)) {
    errors.phone = 'Please enter a valid 10-15 digit phone number';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    name: sanitizedName,
    phone: normalizedPhone,
    errors,
  };
}

/**
 * Full expense submission validator combining all field rules.
 */
export function validateExpenseForm(formData: {
  amount: any;
  categoryId: string;
  accountId: string;
  date: any;
  note?: string;
  allowFutureDates?: boolean;
}): ExpenseValidationResult {
  const errors: ExpenseValidationErrors = {};

  // Amount
  const amountRes = validateExpenseAmount(formData.amount);
  if (!amountRes.isValid && amountRes.error) {
    errors.amount = amountRes.error;
  }

  // Category
  if (!formData.categoryId || !formData.categoryId.trim()) {
    errors.category = 'Please select a category';
  }

  // Account
  if (!formData.accountId || !formData.accountId.trim()) {
    errors.account = 'Please select an account';
  }

  // Date
  const dateRes = validateExpenseDate(formData.date, {
    allowFuture: formData.allowFutureDates ?? false,
  });
  if (!dateRes.isValid && dateRes.error) {
    errors.date = dateRes.error;
  }

  // Note
  const noteRes = validateExpenseNote(formData.note);
  if (!noteRes.isValid && noteRes.error) {
    errors.note = noteRes.error;
  }

  const isValid = Object.keys(errors).length === 0;

  return {
    isValid,
    errors,
    sanitizedData: isValid
      ? {
          amount: amountRes.parsedAmount,
          categoryId: formData.categoryId,
          accountId: formData.accountId,
          date: dateRes.timestamp,
          note: noteRes.sanitizedNote || null,
        }
      : undefined,
  };
}
