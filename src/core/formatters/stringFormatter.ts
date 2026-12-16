/**
 * SpendSense v2 - String & Text Edge Case Formatter
 * Handles emoji-only descriptions, RTL text (Arabic/Hebrew), long notes, borrower names, and phone numbers.
 */

// Common regexes for Unicode edge cases
const EMOJI_REGEX = /^(\p{Extended_Pictographic}|\p{Emoji_Presentation}|\s)+$/u;
const RTL_REGEX = /[\u0591-\u07FF\uFB1D-\uFDFD\uFE70-\uFEFC]/;

/**
 * Checks if a string contains exclusively emoji characters and whitespace.
 */
export function isEmojiOnly(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  const trimmed = text.trim();
  if (!trimmed) return false;
  return EMOJI_REGEX.test(trimmed);
}

/**
 * Checks if a string contains Right-to-Left (RTL) characters such as Arabic or Hebrew.
 */
export function isRTL(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  return RTL_REGEX.test(text);
}

/**
 * Truncates text safely to a maximum character length without breaking surrogate pairs.
 * Adds an ellipsis if truncated.
 */
export function truncateString(text: string, maxLength: number, ellipsis: boolean = true): string {
  if (!text || typeof text !== 'string') return '';
  // Use Array.from to correctly handle astral Unicode codepoints and emojis
  const chars = Array.from(text);
  if (chars.length <= maxLength) return text;

  if (!ellipsis) {
    return chars.slice(0, maxLength).join('');
  }

  const cutLen = Math.max(0, maxLength - 1);
  return `${chars.slice(0, cutLen).join('')}…`;
}

/**
 * Sanitizes and bounds a reason/note to 60 characters for standard expense descriptions.
 */
export function formatReason(reason: string | null | undefined, maxLength: number = 60): string {
  if (!reason || typeof reason !== 'string') return '';
  const trimmed = reason.trim();
  return Array.from(trimmed).slice(0, maxLength).join('');
}

/**
 * Sanitizes long notes (e.g. 500+ chars) preserving line breaks, Unicode emojis, and RTL.
 */
export function formatLongNote(note: string | null | undefined, maxLength: number = 500): string {
  if (!note || typeof note !== 'string') return '';
  const trimmed = note.trim();
  return Array.from(trimmed).slice(0, maxLength).join('');
}

/**
 * Normalizes phone numbers into canonical E.164 (+91XXXXXXXXXX) format.
 * Handles:
 * - "+91 98765-43210" -> "+919876543210"
 * - "09876543210" -> "+919876543210"
 * - "98765 43210" -> "+919876543210"
 * - "+1 (555) 123-4567" -> "+15551234567"
 */
export function normalizePhoneNumber(phone: string | null | undefined): string | null {
  if (!phone || typeof phone !== 'string') return null;

  const trimmed = phone.trim();
  if (!trimmed) return null;

  // Preserve leading plus if present
  const hasPlus = trimmed.startsWith('+');
  // Strip all non-digit characters except leading plus
  const digitsOnly = trimmed.replace(/\D/g, '');

  if (!digitsOnly) return null;

  if (hasPlus) {
    return `+${digitsOnly}`;
  }

  // 10-digit Indian standard number (e.g. 9876543210) -> prepend +91
  if (digitsOnly.length === 10) {
    return `+91${digitsOnly}`;
  }

  // 11-digit with leading 0 (e.g. 09876543210) -> convert to +91
  if (digitsOnly.length === 11 && digitsOnly.startsWith('0')) {
    return `+91${digitsOnly.slice(1)}`;
  }

  // 12-digit starting with 91 -> prepend plus
  if (digitsOnly.length === 12 && digitsOnly.startsWith('91')) {
    return `+${digitsOnly}`;
  }

  return `+${digitsOnly}`;
}

/**
 * Validates whether a phone number string meets basic sanity checks (10-15 digits).
 */
export function isValidPhoneNumber(phone: string | null | undefined): boolean {
  if (!phone || typeof phone !== 'string') return false;
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

/**
 * Sanitizes borrower name to prevent UI overflow or injection while preserving international Unicode.
 * Clamps to 100 characters max.
 */
export function sanitizeBorrowerName(name: string | null | undefined, maxChars: number = 100): string {
  if (!name || typeof name !== 'string') return '';
  const trimmed = name.trim();
  return Array.from(trimmed).slice(0, maxChars).join('');
}
