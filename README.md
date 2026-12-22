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
- Accounts for cash, bank, UPI and cards, with transfers between them
- Expenses with categories, search, filters, receipt photos and bill splitting (equal, by amount, by percentage or by share)
- Monthly and per-category budgets, recurring expenses and subscription reminders
- A daily logging streak on Home

### Lend
- Money you lent or borrowed, per person, with part payments and undo
- A private "pays back on time" score, payment history and shareable statements (PDF or image)
- Reminders that open WhatsApp or your SMS app with the message typed in. You press send.

### Insights and chat
- Safe-to-spend for today, category trends, savings goals and a weekly recap image
- A chat box that answers questions like "how much did I spend on food this month?" from your own data. It's rule-based and runs on the phone.

### Adding expenses
- Bank and UPI SMS import for 14 Indian banks and wallets, skipping OTPs and promos. Incoming payments are matched to open loans.
- Receipt scanning with Google ML Kit, on the phone
- Voice entry in English, Hindi and Hinglish, a home screen widget and quick-add from a notification

### Privacy and backup
- No internet permission: `android.permission.INTERNET` is removed from the manifest
- Everything is stored in the app's private storage. JSON backups can be saved to Documents or shared, and old v1 backups can be imported. See [PRIVACY.md](PRIVACY.md) and [SECURITY.md](SECURITY.md).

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
   - **`spendsense-2.13.1-arm64-v8a.apk`** — Modern 64-bit Android phones *(Recommended)*
   - **`spendsense-2.13.1-armeabi-v7a.apk`** — Legacy 32-bit ARM devices
   - **`spendsense-2.13.1-universal.apk`** — Universal build (all ABIs & x86_64)
2. Verify its SHA-256 hash against [release/SHA256SUMS.txt](release/SHA256SUMS.txt):
   ```powershell
   Get-FileHash release\spendsense-2.13.1-arm64-v8a.apk -Algorithm SHA256
   ```
3. Open the `.apk` on your phone, allow installs from your browser/file manager if prompted, and tap **Install**.

---

## Build Steps on Windows

### Prerequisites
- **Node.js 20+** and **npm**
- **JDK 21** (Temurin / Adoptium)
- **Android Studio / Android SDK** (Android 16 / API 36 platform, `ANDROID_HOME` configured)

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

- [docs/play-store/README.md](docs/play-store/README.md) — Publishing on Google Play: listing, data safety, SMS declaration, checklist
- [CHANGELOG.md](CHANGELOG.md) — Release history from v1.0.0 through v2.13.1
- [PRIVACY.md](PRIVACY.md) — Network isolation & SMS/OCR/voice guarantees
- [SECURITY.md](SECURITY.md) — Threat boundaries & vulnerability reporting
- [CONTRIBUTING.md](CONTRIBUTING.md) — Contributor workflow & design rules
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Code layout, data flow and native plugins
- [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md) — Known issues and items not yet verified on a real device
- [docs/showcase/RELEASE_TEXT.md](docs/showcase/RELEASE_TEXT.md) — Full v2.3.0 release notes & checksums
- [LICENSE](LICENSE) — MIT License
