# SpendSense Old Backup Format & Import Architecture

## Real User Fixture Status (`BLOCKED`)
- Status: **BLOCKED** — no real old-app `.json` backup was available on the build host, so import was verified only against anonymized fixtures.
- When you copy your real backup files to a phone or inspect them later:
  1. Never paste raw personal names/amounts in public logs.
  2. In `Data & Backups` -> `Share / Pick Backup File (.json)`, if your export is a legacy `v1` export (`ss_expenses`, `ss_lendings`, etc.) or `v2` backup (`v2.0.x–v2.2.10`), SpendSense auto-detects it and opens the Preview dialog with record counts, date range, duplicates count, warnings/unmappable fields, and per-month / per-borrower reconciliation totals before merging.
  3. If an unrecognized format appears, the error message displays the detected `version` and top-level key names so the exact schema mapping can be extended cleanly.

## Supported Formats & Mappings

### 1. Legacy v1 LocalStorage Export (`v1_legacy`)
Detected automatically by `isV1Payload()` when any of `ss_expenses`, `ss_lendings`, `ss_settings`, `ss_recurring`, `ss_goals`, `ss_chat`, `ss_backups`, or `ss_budgets` exist.
- `ss_expenses`: Maps `amount` (strips currency symbols & grouping commas while preserving exact decimals), `date` / `timestamp` / `createdAt`, `paymentMode`, `note`, `isRecurring`, and category name/ID. Unknown category names auto-create custom records (`cat_legacy_<slug>`) inside `categories` rather than collapsing to `cat_other`.
- `ss_lendings`: Maps borrower (`borrowerName` / `name` / `person` / `contact`, phone, notes) into `borrowers`, preserves exact decimals & direction (`type` / `direction` / `isBorrowed` -> `'lent' | 'borrowed'`), preserves `payments[]` arrays or legacy `paidAmount` / `returnedAmount` single-field values, and converts `'returned'` -> `'settled'`.
- `ss_recurring` -> `recurring`, `ss_goals` -> `goals`, `ss_chat` -> `chat`, `ss_budgets` / `budgets` / `category_budgets` -> `category_budgets`, `ss_accounts` / `accounts` -> `accounts`.
- **Deterministic Dedupe Keys:** Records omitting explicit `id` receive deterministic FNV-1a content-hash IDs (with within-file occurrence disambiguation), eliminating `Date.now()` instability so importing the same file twice adds **0 duplicate rows**.
- **Legacy XP/Rewards:** Keys such as `ss_xp`, `ss_rewards`, `ss_badges`, `ss_achievements`, `xp`, `badges`, `user_level`, `level`, `confetti` are ignored cleanly with a clear preview notice.
- **Unmappable Fields:** Any unexpected top-level or table keys are recorded in `unmappableFields` and displayed in the preview notice instead of being silently dropped.

### 2. SpendSense v2 Backup (`v2_backup`, v2.0.x – v2.2.10)
- `version: 2`, `app: 'SpendSense'`, `signature: 'SPENDSENSE_V2_BACKUP'`, `data` object tables (`settings`, `accounts`, `categories`, `expenses`, `receipts`, `borrowers`, `lendings`, `payments`, `recurring`, `goals`, `chat`, and optional `budgets`).
- Deprecated XP settings/tables from pre-v2.3 backups are skipped cleanly without errors.
- Missing category/account FKs referenced by imported child rows are auto-created cleanly inside the import transaction before inserting `expenses` / `recurring` / `category_budgets`.

## Transaction & Large-Import Concurrency Design
- **Choice:** **Single atomic `runInTransaction`** with periodic macro-task event-loop yields (`setTimeout(0)` every 500 records) inside `mergeImportData()`.
- **Justification:** Chunked separate transactions would leave partial imported rows committed if row N fails on a disk-full or SQLite constraint error. Running inside one `runInTransaction` guarantees **all-or-nothing atomicity** (any failure triggers automatic `ROLLBACK`), while `txMutexChain` prevents any concurrent DB write from interleaving during the 500-row cooperative UI yield. Tested with 1,500 expenses in unit tests and rollback-verified on injected constraint error.

## Reconciliation Formula
- **Expenses:** Exact sum across imported expenses + grouped chronological totals per `YYYY-MM`.
- **Lendings & Borrowers:** Exact principal sum, payment sum, remaining sum (`max(0, principal - paid)`), and direction preservation (`lent` / `borrowed`) grouped per borrower.
