# Security Policy

## Architectural Privacy & Offline Guarantee

SpendSense is engineered to operate with **zero network access**:

- `android.permission.INTERNET` is explicitly removed in `android/app/src/main/AndroidManifest.xml` using `tools:node="remove"`, verified with `aapt dump badging` on every release APK.
- All SMS parsing, ML Kit receipt OCR, speech processing, and SQLite storage execute exclusively on the user's device.
- Unencrypted SQLite databases, receipts, rolling logs, and SharedPreferences are excluded from Android cloud backup and ADB extraction via `backup_rules.xml` and `data_extraction_rules.xml`.
- An optional `FLAG_SECURE` window protection toggle prevents screenshots and masks the app switcher preview.
- Local crash logs (`app_log_*.log`) strip amounts, phone numbers, account digits, and SMS contents via `piiRedactor.ts`.

## Supported Versions

| Version | Supported |
| :--- | :--- |
| 2.3.x | Yes |
| < 2.3.0 | No |

## Reporting a Vulnerability

If you discover a security or privacy vulnerability (such as unintended permission inheritance, SQLite injection, backup leakage, or PII in logs):

1. **Do not open a public GitHub issue** with exploit details or sensitive data.
2. Open a GitHub Security Advisory (private vulnerability report) or contact the maintainers directly with:
   - App version (`v2.x.x`) and Android API level.
   - Steps to reproduce or PoC snippet.
   - Affected component (`AndroidManifest.xml`, Kotlin plugin, SQLite query, or UI sheet).

We aim to acknowledge reports within 48 hours and release a fix alongside updated release checksums (`release/SHA256SUMS.txt`).
