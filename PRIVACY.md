# SpendSense v2 — Privacy Architecture & Security Guarantees

> **SpendSense Core Privacy Principle**: Your financial life belongs solely to you. Your transactions, bank SMS alerts, account balances, receipts, and personal notes never leave your physical device.

---

## 1. Hard Offline Guarantee: Kernel-Enforced Privacy

Most financial management and budgeting applications rely on remote cloud servers to store ledgers, train algorithms, and monetize transaction graphs. 

SpendSense v2 takes the diametrically opposite approach: **total architectural offline sovereignty**.

### 0 Network Requests & 0 Remote Servers
- SpendSense contains **zero** HTTP clients, zero REST endpoints, and zero cloud synchronization APIs.
- The app operates identically whether your phone is in Airplane Mode, connected to Wi-Fi, or without mobile service.

### Manifest Removal of `INTERNET`
SpendSense enforces this boundary directly at the Android operating system level. In `android/app/src/main/AndroidManifest.xml`:

```xml
<!-- Explicitly remove INTERNET permission to guarantee 100% offline boundary -->
<uses-permission android:name="android.permission.INTERNET" tools:node="remove" />
```

By using the Android manifest merger rule `tools:node="remove"`, SpendSense instructs the compiler to strip any transitively inherited network permissions from all dependencies and native plugins.

**What this guarantees under the Linux kernel**:
- The Android OS assigns SpendSense a unique Linux User ID (UID).
- The Linux kernel enforces network firewall rules per UID. Without the `INTERNET` permission, any attempt by any code or third-party library to open an `AF_INET` socket fails at the kernel level with `EPERM` (Operation not permitted).
- SpendSense **cannot physically send or receive bytes over the network**.

### 0 Telemetry, 0 Analytics, 0 Advertising SDKs
- No Google Analytics, Firebase Analytics, Mixpanel, or Segment.
- No Sentry, Bugsnag, or remote crash reporting daemons.
- No ad networks, tracking pixels, or third-party cookies.
- Optional diagnostic crash logging writes solely to a rolling 500 KB on-device buffer (`logs/app_log_*.log`) with automatic PII redaction stripping amounts, personal names, phone numbers, account digits, and SMS text (`src/core/logging/piiRedactor.ts`), exportable or clearable anytime from **Settings → Data & Storage**.
- Optional Android `FLAG_SECURE` window protection (configurable in **Settings → Privacy & Security**) prevents screenshots and masks thumbnails in the recent apps switcher.

---

## 2. On-Device SMS Expense Ingestion

When the user grants the optional `READ_SMS` / `RECEIVE_SMS` permission, SpendSense automates expense tracking by parsing incoming financial alerts. Here is how your privacy is protected during that process:

### Strict Sender Whitelisting
SpendSense only inspects messages originating from verified Indian banking and UPI sender codes:
- **Banking Signatures**: HDFC Bank (`HDFCBK`), State Bank of India (`SBIINB`, `SBIPSG`), ICICI Bank (`ICICIB`), Axis Bank (`AXISBK`), Kotak Mahindra Bank (`KOTAKB`), Punjab National Bank (`PNBSMS`), Bank of Baroda (`BARODB`), Canara Bank (`CANBNK`), IDFC FIRST Bank (`IDFCFB`), Yes Bank (`YESBNK`), IndusInd Bank (`INDUSB`).
- **UPI & Payment Providers**: Paytm (`PAYTM`), PhonePe (`PHONEPE`), Google Pay (`GPAY`), Amazon Pay (`AMAZON`).

Messages from personal contacts, unknown 10-digit mobile numbers, or unverified sender IDs are immediately skipped.

### Zero Storage of Raw SMS Texts
SpendSense **never stores raw SMS messages** in persistent storage:
1. When an SMS arrives, the native broadcast receiver passes the text directly to an on-device regex token extractor in memory.
2. The tokenizer extracts only normalized financial attributes:
   - `amount` (e.g., `450.00`)
   - `direction` (`debit` or `credit`)
   - `account_last4` (e.g., `1234`)
   - `merchant` (e.g., `Swiggy` or `Zomato`)
   - `timestamp` (Unix epoch milliseconds)
3. An irreversible SHA-256 hash of the SMS content (`body_hash`) is generated to prevent duplicate entries.
4. The raw SMS string is immediately discarded from memory. The background `SharedPreferences` staging queue and SQLite database only store the structured financial tokens.

### 0% OTP False Positives & Sensitive Content Filtering
SpendSense contains an explicit negative filter ruleset:
- **One-Time Passwords (OTPs)**: Regexes matching `\b\d{4,8}\s+is\s+your\s+(?:secret\s+)?otp\b`, `one\s*time\s*password`, and `verification\s*code` trigger immediate rejection. OTPs are never parsed, queued, or recorded.
- **Promotional Marketing & Spams**: Messages containing loan offers, pre-approved credit cards, investment pitches, or marketing URLs are discarded.
- **Failed Transactions**: Transaction failure notices and reversal announcements are flagged and excluded from expense totals.

---

## 3. Receipt Photos & Offline Optical Character Recognition (OCR)

### Bundled Google ML Kit Latin Model
Receipt scanning in SpendSense is powered by Google ML Kit's bundled text recognition engine:
- Dependency: `com.google.mlkit:text-recognition:16.0.0`.
- The neural network model weights are **packaged directly inside the APK**.
- Image processing, edge detection, and character recognition execute 100% on your device's CPU/GPU via Android NDK.
- **Zero camera frames, captured images, or OCR text fragments are ever transmitted to Google Cloud or any third party**.

### Private Sandboxed File Storage
- Captured receipt photos are saved in the application's private, encrypted-ready internal storage directory (`Context.getFilesDir()`, accessible in Capacitor as `Directory.Data/receipts/`).
- Android's application sandbox isolates these files: no other app on your phone can access, read, or index your receipt photos.
- Receipt photos are never written to the public shared `DCIM/` or `Pictures/` folders unless you explicitly tap "Export".

---

## 4. Voice Expense Logging & Speech Data

When using voice logging to speak expenses in English, Hindi, or Hinglish:
- SpendSense connects to the local Android `SpeechRecognizer` service.
- If your device has offline speech packs installed (via Google Speech Services or system voice settings), audio transcription is processed entirely offline on the device hardware.
- The raw audio stream is processed as an ephemeral stream: SpendSense **does not record, store, or serialize raw audio files** to disk. Only the resulting text string (e.g., *"Auto 120 rupaye"*) is passed to the parser, converted into an expense, and committed to SQLite.

---

## 5. Local Storage, Backup Deduplication & Encryption

### SQLite with Write-Ahead Logging (WAL)
All application data is stored in a structured relational SQLite database (`spendsense.db`):
- Operates in native Write-Ahead Logging (`WAL`) mode with `NORMAL` synchronous durability.
- Ensures atomic transactions (`runInTransaction`): if an unexpected shutdown occurs, your financial ledger will never be corrupted or left in a partial state.

### Deduplicated Content-Addressable Receipt Pool
When creating backup archives:
- SpendSense does not bloat backup files with redundant Base64 strings.
- Receipt images are indexed into a content-addressable pool using their cryptographic **SHA-256** checksum.
- Rolling daily backups reference identical receipt photos by hash. If you back up 200 high-resolution receipts across 5 rolling snapshots, the total disk usage remains under 60 MB.
- Restores perform byte-by-byte SHA-256 verification to ensure that restored receipts are mathematically identical to original captures.

---

## 6. How to Delete Your Data

You have absolute, unmitigated ownership of your data. You can permanently destroy your financial records at any time:

### Method 1: In-App Database Wipe (Immediate Purge)
1. Open SpendSense and tap **Settings** in the top navigation bar.
2. Navigate to **Data Management** &rarr; **Danger Zone**.
3. Tap **Wipe All Data**.
4. Confirm by typing the confirmation prompt or tapping **Erase Everything**.

**What happens immediately**:
- All 11 relational SQLite tables are completely purged (`DELETE FROM` all tables).
- All stored receipt images in `Directory.Data/receipts/` and the backup pool in `Directory.Data/backups/` are physically unlinked and deleted from storage.
- The native `SharedPreferences` quick-add queue is wiped.
- All internal caches and event bus listeners are reset.

### Method 2: System-Level Uninstall
Because SpendSense stores 100% of its data in Android's private app sandbox:
1. Long-press the SpendSense app icon on your home screen or app drawer.
2. Tap **App info** &rarr; **Uninstall** (or drag to Uninstall).
3. The Android operating system immediately and irreversibly deletes the application's entire private directory, including all SQLite databases, receipt photos, settings, and encryption keys.

No traces remain on your device, and no cloud backups exist anywhere in the world.
