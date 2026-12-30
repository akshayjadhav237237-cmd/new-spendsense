# Sovane

[![CI](https://github.com/akshayjadhav237237-cmd/new-spendsense/actions/workflows/ci.yml/badge.svg)](https://github.com/akshayjadhav237237-cmd/new-spendsense/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Network Isolation](https://img.shields.io/badge/Network-0%20INTERNET%20Permission-green.svg)](PRIVACY.md)

**I built Sovane to track expenses and money I lend to friends. The Android app runs offline (`android.permission.INTERNET` is removed from the manifest). It turns bank and UPI SMS into expenses you approve, with no account and no ads.**

Sovane was called SpendSense until version 2.13.1. The Android app ID is now `com.sovane.app`, so it installs as a separate app and starts empty. [Move your data with a backup file](INSTALL.md#moving-from-the-old-app).

> **Note:** The screenshots and GIF are **browser mockups**. I recorded them in headless Chrome at `430x932` with sample data and simulated status bars. They are from older versions and may still show the old name.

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
    <img src="docs/showcase/mockup-light-row.png" alt="Sovane Light Mode Showcase (synthetic mockup)" width="100%" />
    <img src="docs/showcase/mockup-dark-row.png" alt="Sovane Dark Mode Showcase (synthetic mockup)" width="100%" />
  </p>

  <p align="center">
    <img src="docs/showcase/spendsense-demo.gif" alt="Sovane Walkthrough Demo (browser recording)" width="280" />
  </p>

</details>

---

## Features

### Bank and UPI SMS
- Finds payment alerts on the phone and lists them for you to approve. Recognises 11 Indian banks and four payment apps by name, and reads other senders that use a similar format.
- Checks new messages as they arrive, even when the app is closed. Auto-add is off until you turn it on.
- Auto-add only adds payments to clear shops. Money sent to a person, or to a payee the app doesn't recognise, waits for you.
- Open **Expenses → SMS** to save a message as an expense, a loan or a repayment. You can move or undo it later without counting it twice.
- Ignores personal phone numbers, OTPs and offers. The message text is never stored.
- No SMS permission? Paste a bank message instead.

### Track
- Accounts for cash, bank, UPI and cards, with transfers between them
- Expenses with categories, search, filters, receipt photos and bill splitting (equal, by amount, by percentage or by share)
- Monthly and category budgets, savings goals, recurring expenses and subscription reminders
- Receipt scanning on the phone, voice entry in English, Hindi and Hinglish, a home screen widget and quick add from a notification

### Money lent
- Money you lent or borrowed, per person, with part payments and undo
- Incoming payments can be matched to an open entry
- Statements to share as a PDF or image
- Reminders that open WhatsApp or your SMS app with the message typed in. You press send.

### Summary and chat
- Safe-to-spend for today, category trends and a weekly recap image
- A chat box that answers questions like "how much did I spend on food this month?" from your own data. It follows fixed rules and runs on the phone.

### Privacy
- `android.permission.INTERNET` is removed from the manifest, and CI checks the finished release build for it
- Records are kept in the app's private storage, and Android cloud backup is switched off. Backup files you save are not encrypted.
- Voice entry uses the phone's own speech service, often Google's, which may send audio to its servers. Sovane receives only the text.
- See [PRIVACY.md](PRIVACY.md) and [SECURITY.md](SECURITY.md)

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

## Install on Android

Sovane is being prepared for Google Play. Until then, install an APK. Full steps are in [INSTALL.md](INSTALL.md).

1. Open the [Releases page](https://github.com/akshayjadhav237237-cmd/new-spendsense/releases) and download an APK. Builds marked **test** install as a separate app (`com.sovane.app.dev`).
2. Compare its SHA-256 with the `SHA256SUMS.txt` attached to the same release.
3. Open the file on your phone, allow installs from your browser or file manager if asked, and tap **Install**.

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

# 4. Assemble APK (debug build uses com.sovane.app.dev and requires no release keystore)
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

Release builds (`assembleRelease`, `bundleRelease`) need your own `android/keystore.properties`, which Git ignores. CI also builds a release bundle with a throwaway key to check R8, permissions and 16 KB alignment. Never publish that one.

---

## Documentation & Policies

- [docs/play-store/README.md](docs/play-store/README.md): publishing on Google Play, step by step
- [docs/DEVICE_VERIFY_LATER.md](docs/DEVICE_VERIFY_LATER.md): checks that still need a real phone
- [INSTALL.md](INSTALL.md): installing, permissions and moving data
- [PRIVACY.md](PRIVACY.md): privacy policy
- [SECURITY.md](SECURITY.md): how data is protected, and reporting a problem
- [CHANGELOG.md](CHANGELOG.md): release history
- [CONTRIBUTING.md](CONTRIBUTING.md): how to contribute
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): code layout, data flow and native plugins
- [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md): known limits
- [LICENSE](LICENSE): MIT License
