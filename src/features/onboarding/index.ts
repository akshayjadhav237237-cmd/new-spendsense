/**
 * SpendSense v2 - First-Run Onboarding Feature
 *
 * Implements W3-17:
 * - 4 screens: Welcome & Offline Guarantee, Profile Name & Currency Symbol (Default ₹),
 *   Monthly Budget Goal, Theme Picker with live surface & palette preview.
 * - Followed by explain-first permission primer (SMS auto-read, Notifications, Mic, Camera) with skippable options.
 * - Persists completed state in SQLite settings (`has_completed_onboarding: 'true'`).
 */

export * from './OnboardingModal';
