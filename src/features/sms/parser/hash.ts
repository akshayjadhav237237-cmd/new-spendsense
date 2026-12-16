/**
 * SpendSense v2 - Idempotent SMS Hasher
 * Pure TypeScript implementation of 64-bit deterministic hash(sender + body + date).
 * Ensures zero-dependency, platform-independent idempotency across Android WebView, Node, and Web.
 */

/**
 * Computes a deterministic 64-bit hex hash for an SMS message using FNV-1a 64-bit.
 */
export function hashSms(sender: string, body: string, date: number | string): string {
  // Normalize components: trim and collapse excess whitespace
  const normSender = (sender || '').trim().toLowerCase();
  const normBody = (body || '').trim().replace(/\s+/g, ' ');
  const normDate = typeof date === 'number' ? Math.floor(date / 1000) * 1000 : String(date).trim();

  const input = `${normSender}|${normBody}|${normDate}`;

  // 64-bit FNV-1a hash using two 32-bit halves (high and low)
  let h1 = 0x811c9dc5; // 32-bit offset basis 1
  let h2 = 0x84222325; // 32-bit offset basis 2

  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);

    h2 ^= code;
    h2 = Math.imul(h2, 0x5bd1e995);
  }

  // Convert both 32-bit unsigned integers to 8-character hex
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');

  return `${hex1}${hex2}`;
}
