# SpendSense

[![CI](https://github.com/akshayjadhav237237-cmd/new-spendsense/actions/workflows/ci.yml/badge.svg)](https://github.com/akshayjadhav237237-cmd/new-spendsense/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Network Isolation](https://img.shields.io/badge/Network-0%20INTERNET%20Permission-green.svg)](PRIVACY.md)

**A personal expense and peer-lending manager for Android with zero internet permission (`android.permission.INTERNET` removed in manifest).**

> **Note:** The preview images and walkthrough GIF below are **synthetic mockup / browser recording** captures rendered in headless Chrome at `430x932` with seeded demo data and synthetic status bars.

<table>
  <tr>
    <td><img src="docs/showcase/home-light.png" alt="Home Light (synthetic mockup)" width="145" /></td>
    <td><img src="docs/showcase/expenses-light.png" alt="Expenses Light (synthetic mockup)" width="145" /></td>
    <td><img src="docs/showcase/lend-light.png" alt="Lend Light (synthetic mockup)" width="145" /></td>
    <td><img src="docs/showcase/summary-dark.png" alt="Summary Dark (synthetic mockup)" width="145" /></td>
    <td><img src="docs/showcase/chat-dark.png" alt="Chat Dark (synthetic mockup)" width="145" /></td>
    <td><img src="docs/showcase/settings-dark.png" alt="Settings Dark (synthetic mockup)" width="145" /></td>
  </tr>
</table>

<details>
  <summary>View Full 10-Screen Showcase (Light &amp; Dark Synthetic Mockups) + Browser Recording Walkthrough GIF</summary>

  <p align="center">
    <img src="docs/showcase/mockup-light-row.png" alt="SpendSense Light Mode Showcase (synthetic mockup)" width="100%" />
    <img src="docs/showcase/mockup-dark-row.png" alt="SpendSense Dark Mode Showcase (synthetic mockup)" width="100%" />
  </p>

  <p align="center">
    <img src="docs/showcase/spendsense-demo.gif" alt="SpendSense Walkthrough Demo (browser recording)" width="280" />
  </p>

</details>

---

## Features

### Track
- **Multi-Wallet Ledgers**: Manage Cash, Bank Accounts, UPI Wallets, Cards, and account-to-account transfers with `en-IN` (`₹`) formatting.
- **Expenses & Split Bills**: Date-grouped feeds with 3-dot action menus (`Edit`, `Split with friends`, `View Receipt`, `Delete`), 12 categories, full search/filter, compressed receipt attachments ($\le 1600$ px JPEG 80), and equal/custom/percentage/share bill splitting.
- **Budgets & Subscriptions**: Monthly allowance tracker, per-category alert limits, recurring rules, and upcoming subscription reminders.
- **Consecutive-Day Streak**: Displays current daily expense logging streak in the Home header.

### Lend
- **Peer Loan Ledger**: Track both **Lent** and **Borrowed** records per contact profile with partial payment tracking and settlement undo.
- **Borrower Reliability & Statements**: Local credit score (0–100), payment timelines, PDF/PNG ledger statements, and SMS/WhatsApp payment reminders.

### Insights & Chat
- **Safe-to-Spend & Weekly Recaps**: Daily allowance tracking, category spend trends, savings goals, and shareable weekly summary images.
- **Query Chat**: Local rule-based financial query assistant over your SQLite database for spending totals, category breakdowns, and pending loans.

### Capture & Widgets
- **Bank & UPI SMS Inbox**: Regex parser supporting 14 Indian banks/wallets with OTP and promo rejection; matches incoming credits to open loans.
- **Receipt OCR**: Bundled Google ML Kit Latin text recognition (`com.google.mlkit:text-recognition`) extracts totals, merchants, and dates inside device memory.
- **Voice Logging & Quick-Add**: English, Hindi, and Hinglish speech parser plus Android Home Screen AppWidget and Notification RemoteInput quick entry.

### Privacy & Backup
- **No Network Permission**: `android.permission.INTERNET` is stripped from the APK manifest via `tools:node="remove"`.
- **Local Storage & Import/Export**: Transactions, receipts (`Directory.Data/receipts/`), rolling snapshots (`Directory.Data/backups/`), and PII-redacted diagnostic logs stay inside Android app storage; supports JSON backup export/restore with legacy v1 backup preview, deduplication, and reconciliation totals. Details in [PRIVACY.md](PRIVACY.md) and [SECURITY.md](SECURITY.md).

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **UI & State** | React 18.3, TypeScript 5.7, Tailwind CSS 3.4, Framer Motion 11.18 (modals/sheets only), `@material-symbols/svg-400`, Geist Variable Font |
| **Native Container** | Capacitor 7 (`@capacitor/android`, `@capacitor/camera`, `@capacitor/filesystem`, `@capacitor/share`) |
| **Database** | SQLite (WAL mode) via `@capacitor-community/sqlite` 7.0 + atomic migrations, `PRAGMA quick_check`, and `runInTransaction` lifecycle |
| **ML & Native Plugins** | Google ML Kit Text Recognition 16.0, Kotlin plugins (`SmsReceiver`, `OcrScannerPlugin`, `VoiceInputPlugin`, `QuickAddPlugin`, `PrivacyScreenPlugin`, `ContactPickerPlugin`) |
| **Design System** | Flat Light & Dark surfaces, OKLCH neutral/accent tokens, 5-step type scale (`12/13/16/22/32`px), `.font-tabular` numerals |

---

## Install on Android (Sideloading)

1. Download the latest APK from the [Releases page](https://github.com/akshayjadhav237237-cmd/new-spendsense/releases):
   - **`spendsense-2.3.0-arm64-v8a.apk`** — Modern 64-bit Android phones *(Recommended)*
   - **`spendsense-2.3.0-armeabi-v7a.apk`** — Legacy 32-bit ARM devices
   - **`spendsense-2.3.0-universal.apk`** — Universal build (all ABIs & x86_64)
2. Verify its SHA-256 hash against [release/SHA256SUMS.txt](release/SHA256SUMS.txt):
   ```powershell
   Get-FileHash release\spendsense-2.3.0-arm64-v8a.apk -Algorithm SHA256
   ```
3. Open the `.apk` on your phone, allow installs from your browser/file manager if prompted, and tap **Install**.

---

## Build Steps on Windows

### Prerequisites
- **Node.js 20+** and **npm**
- **JDK 21** (Temurin / Adoptium)
- **Android Studio / Android SDK** (API 35 Build-Tools 34.0.0+, `ANDROID_HOME` configured)

### Commands

```powershell
# 1. Install dependencies
npm ci

# 2. Run token, fluff, scale, literal, and TypeScript checks
npm run lint

# 3. Build production web bundle & sync native project
npm run build
npx cap sync android

# 4. Assemble APK (debug build uses com.spendsense.app.dev and requires no release keystore)
cd android
.\gradlew.bat assembleDebug
# Output: android\app\build\outputs\apk\debug\
```

On macOS/Linux use `./gradlew assembleDebug` instead.

### Tests

```bash
npm test   # builds dist/, then runs the theme matrix, unit, E2E and accessibility suites
```

Extra Playwright verification harnesses (layout lint, button sweep, stress tests) live in `scripts/stage1`–`scripts/stage7` and run with `npx tsx <script>`.

For signed release builds (`assembleRelease`), configure your own local `android/keystore.properties` (excluded from source control via `.gitignore`).

---

## Documentation & Policies

- [CHANGELOG.md](CHANGELOG.md) — Release history from v1.0.0 through v2.3.0
- [PRIVACY.md](PRIVACY.md) — Network isolation & SMS/OCR/voice guarantees
- [SECURITY.md](SECURITY.md) — Threat boundaries & vulnerability reporting
- [CONTRIBUTING.md](CONTRIBUTING.md) — Contributor workflow & design rules
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Code layout, data flow and native plugins
- [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md) — Known issues and items not yet verified on a real device
- [docs/showcase/RELEASE_TEXT.md](docs/showcase/RELEASE_TEXT.md) — Full v2.3.0 release notes & checksums
- [LICENSE](LICENSE) — MIT License
