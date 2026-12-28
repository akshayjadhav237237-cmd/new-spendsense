/**
 * The phone's speech service may send audio online, so the user is told once,
 * before the first microphone request. Only "Continue" is remembered.
 */
const NOTICE_KEY = 'spendsense_voice_notice_accepted';

// Covers this session if localStorage is unavailable.
let acceptedThisSession = false;

export function hasAcceptedVoiceNotice(): boolean {
  if (acceptedThisSession) return true;
  try {
    return localStorage.getItem(NOTICE_KEY) === '1';
  } catch {
    return false;
  }
}

export function acceptVoiceNotice(): void {
  acceptedThisSession = true;
  try {
    localStorage.setItem(NOTICE_KEY, '1');
  } catch {
    // Kept in memory for this session.
  }
}
