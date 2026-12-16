# SpendSense v2 — Migration Guide: Upgrading from v1.2 PWA

This document provides a comprehensive, step-by-step guide for migrating user data from the legacy **SpendSense v1.2 PWA (Progressive Web App)** to **SpendSense v2 (Android APK)**.

---

## 1. Executive Summary & Zero Data Loss Guarantee

SpendSense v2 introduces an enterprise-grade, offline-first SQLite relational database engine, multi-wallet accounts, receipt image preservation, and a normalized debt ledger. 

To ensure a seamless transition for existing users:
- **100% Offline & Local**: Migration is performed entirely on-device without any cloud transmission or external telemetry.
- **Zero Data Loss Guarantee**: All historical expenses, notes, payment modes, timestamps, categories, savings goals, recurring rules, and borrower loan repayments are preserved.
- **Automated Schema Mapping**: The v2 migration engine automatically detects legacy v1 JSON exports, extracts relational entities (such as borrowers and partial payments), and maps legacy text categories to v2 canonical category IDs.
- **Non-Destructive Merge Mode**: Primary key deduplication ensures that importing a v1 backup into an active v2 database safely merges records without duplicating identical entries or corrupting existing v2 accounts.

---

## 2. Architectural Comparison: v1 PWA vs. v2 Android

| Dimension | SpendSense v1.2 PWA | SpendSense v2 Android APK |
|---|---|---|
| **Storage Engine** | Browser `localStorage` (Key-Value, 5MB limit) | Native SQLite Database (`@capacitor-community/sqlite`, relational) |
| **Data Integrity** | Unindexed JSON blobs, prone to quota clearing | ACID-compliant transactions, foreign keys, index-backed queries |
| **Lending & Debt** | Flat lending records with inline status string | Normalized `borrowers`, `lendings`, and `payments` tables with partial installments |
| **Accounts / Wallets** | Single implicit cash pool | Multi-wallet architecture (`accounts` table: Cash, Bank, UPI, Credit Card) |
| **Categories** | Arbitrary free-text strings | 12 standardized category entities (`cat_food`, `cat_transport`, etc.) |
| **Receipt Attachments** | Not supported or temporary blob URLs | Persistent on-device image storage with manifest pool deduplication |
| **Backup Engine** | Manual single-file JSON export | Automated launch snapshots, 5-slot FIFO pruning, and full JSON bundle export |

---

## 3. Step-by-Step Migration Walkthrough

```
┌─────────────────────────┐       ┌─────────────────────────┐       ┌─────────────────────────┐
│       STEP 1            │       │       STEP 2            │       │       STEP 3            │
│  Export v1 Backup JSON  │ ────> │  Install SpendSense v2  │ ────> │ Open Data & Backups     │
│  (from PWA in Browser)  │       │  (APK on Android)       │       │ (Settings -> Backups)   │
└─────────────────────────┘       └─────────────────────────┘       └─────────────────────────┘
                                                                                 │
                                                                                 ▼
┌─────────────────────────┐       ┌─────────────────────────┐       ┌─────────────────────────┐
│       STEP 6            │       │       STEP 5            │       │       STEP 4            │
│ Create v2 First Snapshot│ <──── │ Post-Migration Audit    │ <──── │ Import & Auto-Migrate   │
│ (Instant Backup Lock)   │       │ (Verify Balances/Data)  │       │ (Format Detection + Tx) │
└─────────────────────────┘       └─────────────────────────┘       └─────────────────────────┘
```

### Step 1: Export Data from SpendSense v1 PWA
1. Open your existing SpendSense v1.2 application in your browser (e.g., Chrome, Safari, Samsung Internet, Edge).
2. Navigate to **Settings** (gear icon) in the bottom navigation.
3. Scroll down to the **Data & Storage** section.
4. Tap **Export Backup** (or **Download JSON Backup**).
5. Your browser will download a JSON backup file named:
   ```
   ss_backup_YYYY-MM-DD.json
   ```
   *(e.g., `ss_backup_2026-11-20.json` or `spendsense_v1_backup.json`)*.
6. **Device Tip**: If you performed the export on a desktop computer, transfer the JSON file to your Android phone via USB cable, Google Drive, Bluetooth, or local file sharing.

---

### Step 2: Install SpendSense v2 Android APK
1. Download or copy the production universal APK package:
   ```
   spendsense-2.0.0-universal.apk
   ```
2. On your Android device, tap the APK in your file manager or browser downloads.
3. If prompted, allow **Install unknown apps** for your file manager.
4. Tap **Install** and complete setup.

> **Developer / Power User Alternative (ADB)**:
> If connected via USB debugging with ADB:
> ```bash
> adb install -r android/app/build/outputs/apk/release/spendsense-2.0.0-universal.apk
> ```

---

### Step 3: Navigate to "Data & Backups" in SpendSense v2
1. Launch **SpendSense v2** on your Android device.
2. Complete the initial quick onboarding or default cash wallet confirmation.
3. Tap **Settings** (the gear icon on the right side of the bottom navigation bar).
4. Tap the **Data & Backups** row (under the Preferences & Data section).
5. The unified Data Manager opens. Under the **Data Portability** section, notice the dedicated migration banner:
   > **Upgrading from SpendSense v1 PWA?**  
   > *You can import your legacy v1 JSON backup directly. Expenses, categories, borrowers, and loan repayments will automatically convert to SpendSense v2 relational format.*

---

### Step 4: Import and Automatic Schema Conversion
1. In the **Import Data JSON** card, tap **Select Backup File**.
2. Android's native system file picker will open. Locate and select your saved `ss_backup_*.json` file.
3. The built-in SpendSense v2 Migration Engine (`src/features/data/v1Migration.ts`) automatically detects the v1 structure:
   - Detects legacy keys: `ss_expenses`, `ss_lendings`, `ss_settings`, `ss_recurring`, `ss_goals`, `ss_chat`, and `ss_backups`.
   - Maps each expense to the relational SQLite schema and links it to the primary default cash wallet (`acc_default_cash`).
   - Translates free-text category strings (e.g. `"Dining"`, `"Groceries"`, `"Cab"`, `"Uber"`, `"Doctor"`) to canonical v2 category IDs.
   - Extracts unique borrower entities and normalizes debts into `lendings` and `payments` tables.
4. An **Import Backup Preview** modal appears displaying an exact count of items found:
   - **Expenses**: Historical transactions to be imported.
   - **Lendings & Debt**: Loans and debts detected.
   - **Categories**: System & custom categories.
   - **Goals**: Target amounts and savings milestones.
   - **Accounts**: Wallet assignments.
5. Tap **Confirm & Import**.
6. The migration runs inside an ACID-compliant SQLite transaction (`runInTransaction`). 
7. Upon completion, a success toast notification appears:
   ```
   Imported X records and restored 0 receipts!
   ```
   The event bus immediately refreshes the UI across all tabs.

---

### Step 5: Post-Migration Verification Checklist

Before archiving your v1 backup, run through this 5-point verification checklist:

| Verification Item | What to Check | Expected Result in v2 |
|---|---|---|
| **1. Total Expense Count** | Go to **Expenses** tab; review the monthly summary card and count badge. | Total expense sum and count match your v1 monthly history. |
| **2. Borrowers & Lending Balances** | Go to **Lending** tab; check the Borrowers contact list and active loans. | All persons are listed; partial repayments are recorded; settled loans show as **Settled**. |
| **3. Category Mapping** | Inspect expense items in the list. | Icons and category tags (e.g., Food & Dining, Transport, Health) display correctly. |
| **4. Savings Goals & Recurring** | Open **Settings -> Recurring** and check any savings targets. | Active monthly subscriptions and goals show correct targets and intervals. |
| **5. Take a Fresh v2 Snapshot** | In **Data & Backups**, tap **Backup Now**. | An instantaneous native v2 SQLite snapshot is created in stored snapshots. |

---

## 4. Technical Migration Details & Relational Mapping

### 4.1. Entity Mapping Matrix

```
LEGACY v1 (localStorage JSON)             SPENDSENSE v2 (SQLite Relational)
┌───────────────────────────────┐         ┌───────────────────────────────┐
│ ss_expenses:                  │         │ expenses:                     │
│  - id: "exp_1"                │ ──────> │  - id: "exp_1"                │
│  - amount: 450                │         │  - amount: 450                │
│  - category: "Food & Dining"  │         │  - category_id: "cat_food"    │
│  - date: 1700000000           │         │  - account_id: "acc_default"  │
│  - paymentMode: "cash"        │         │  - date: 1700000000000        │
└───────────────────────────────┘         └───────────────────────────────┘
                                          
┌───────────────────────────────┐         ┌───────────────────────────────┐
│ ss_lendings:                  │ ──────> │ borrowers:                    │
│  - id: "len_101"              │    │    │  - id: "bor_rahul_sharma_1"   │
│  - borrowerName: "Rahul"      │    │    │  - name: "Rahul"              │
│  - phone: "9876543210"        │    │    │  - phone: "9876543210"        │
│  - amount: 2000               │    │    └───────────────────────────────┘
│  - paidAmount: 500            │    │    ┌───────────────────────────────┐
│  - status: "pending"          │    ├──> │ lendings:                     │
│                               │    │    │  - id: "len_101"              │
│                               │    │    │  - borrower_id: "bor_rahul_1" │
│                               │    │    │  - amount: 2000               │
│                               │    │    │  - status: "pending"          │
│                               │    │    └───────────────────────────────┘
│                               │    │    ┌───────────────────────────────┐
│                               │    └──> │ payments:                     │
│                               │         │  - id: "pmt_len_101_v1..."    │
│                               │         │  - lending_id: "len_101"      │
│                               │         │  - amount: 500                │
└───────────────────────────────┘         └───────────────────────────────┘
```

### 4.2. Category Mapping Dictionary

SpendSense v2 normalizes legacy free-text category strings to canonical category IDs:

| v1 Category Strings / Substrings | Canonical v2 Category ID | Default Display Name | Icon |
|---|---|---|---|
| `food`, `dining`, `food & dining`, `groceries`, `restaurant`, `eat` | `cat_food` | Food & Dining | 🍔 UtensilsCrossed |
| `transport`, `travel`, `cab`, `auto`, `fuel`, `petrol`, `uber`, `ola` | `cat_transport` | Transportation | 🚗 Car |
| `study`, `education`, `books`, `course`, `tuition` | `cat_study` | Education | 📚 GraduationCap |
| `health`, `medical`, `medicine`, `pharmacy`, `doctor` | `cat_health` | Healthcare | 💊 HeartPulse |
| `shopping`, `clothes`, `clothing`, `electronics`, `amazon`, `flipkart` | `cat_shopping` | Shopping | 🛍️ ShoppingBag |
| `entertainment`, `movies`, `cinema`, `games`, `gaming`, `netflix` | `cat_entertainment` | Entertainment | 🎬 Film |
| `utilities`, `bills`, `electricity`, `water`, `gas`, `wifi`, `broadband` | `cat_utilities` | Bills & Utilities | ⚡ Zap |
| `rent`, `housing`, `room`, `hostel` | `cat_rent` | Housing & Rent | 🏠 Home |
| `gym`, `fitness`, `workout`, `sports` | `cat_gym` | Fitness & Gym | 🏋️ Dumbbell |
| `coffee`, `cafe`, `tea`, `chai`, `starbucks` | `cat_coffee` | Coffee & Snacks | ☕ Coffee |
| `recharge`, `phone`, `mobile`, `jio`, `airtel` | `cat_recharge` | Phone & Recharge | 📱 Smartphone |
| *Any unrecognized or empty category* | `cat_other` | Miscellaneous | 📦 HelpCircle |

### 4.3. Loan Repayment and Status Migration
- In v1, repayments were either stored in an inline `paidAmount` field or embedded in a loose array.
- The v2 migration engine calculates total repayments and generates individual `payments` table rows.
- If a v1 loan had status `'returned'` or `'settled'`, v2 verifies that `sum(payments) == amount`. If no explicit payment breakdown existed, a settlement payment row is automatically generated so the mathematical balance in v2 remains zero.
- Outstanding debts retain their `'pending'` or `'overdue'` status, with remaining balances calculated reactively via `amount - COALESCE(SUM(payments.amount), 0)`.

---

## 5. Troubleshooting & FAQ

### Q1: The app displays "Unrecognized file format" when selecting the file.
**Cause**: The selected file is not a valid JSON document or does not contain recognized SpendSense keys.  
**Resolution**:
1. Open the file in a text editor (e.g., Notepad, VS Code) to verify it is valid JSON.
2. Confirm that the top-level JSON contains at least one SpendSense key: `ss_expenses`, `ss_lendings`, `ss_settings`, or `signature: "SPENDSENSE_V2_BACKUP"`.
3. If the file was exported as a `.txt` or `.html` file by mistake, rename its extension to `.json`.

### Q2: What happens if I import my backup twice? Will expenses be duplicated?
**No**. SpendSense v2 implements strict primary key deduplication during import. When an expense or lending record has an existing ID, the SQLite merge engine executes an upsert (`INSERT OR REPLACE`), ensuring zero duplicate entries.

### Q3: Will importing my v1 backup delete expenses I already entered in v2?
**No**. The v2 import engine uses a non-destructive merge strategy. Existing expenses with unique IDs will remain in your database untouched.

### Q4: How are timestamps and time zones handled?
v1 allowed dates in various formats (ISO-8601 strings, UNIX epoch seconds, and milliseconds). The v2 migration engine normalizes all timestamps to standard epoch milliseconds (`Date.now()` style integers) with bounds checking (< 100 billion converted from seconds to milliseconds).

### Q5: Can I export my data from SpendSense v2 back to JSON?
**Yes**. SpendSense v2 provides a full-fidelity **Export All Data JSON** feature in **Settings -> Data & Backups -> Export All Data JSON**. The resulting backup file includes the full relational schema, settings, and base64-encoded receipt photo attachments.

---

## 6. Support & Feedback

If you encounter an issue during migration:
- Check that your Android OS version is Android 8.0 (API level 26) or higher.
- Review recent snapshot files under **Settings -> Data & Backups -> Stored Snapshots**.
- Report issues with your sanitized backup structure to the SpendSense team.
