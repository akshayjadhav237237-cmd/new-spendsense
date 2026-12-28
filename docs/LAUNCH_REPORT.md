# Sovane 2.14.0 (versionCode 35) — Launch Report

Date: 28 December 2026
Branch: `handoff-wip` (base `main` at `4b05847`, `origin/launch-audit` left untouched)

## Verdict: **Conditional No-Go (code ready for device + Android CI verification)**

All automated web, database migration, security policy, unit, E2E, UI regression, and accessibility checks pass on Linux. Do **not** publish to Google Play until the Android/Kotlin build, CI release check, store screenshots, real-phone verification, and owner items below are completed.

## Owner Decisions Applied
- **Pro / Play Billing:** Deferred. 2.14.0 launches free (no billing dependency ported).
- **Base branch:** `handoff-wip`. Separate `origin/launch-audit` branch left untouched.
- **SMS activity placement:** Inside **Expenses** via an `Expenses | SMS` segmented switch at the top (keeps bottom navigation at 5 tabs for small screens).

## What Shipped on `handoff-wip` (since `ee34072`)

### Audit Fixes Completed
1. **Bug 12 fixed** (`src/features/lend/LendingCard.tsx`): Added a 10px pointer-drag guard on `borrower-profile-btn` so sideways drags no longer trigger a synthetic click that opens the borrower profile sheet over the card.
2. **Android backup disabled** (`android/app/src/main/AndroidManifest.xml`): Set `android:allowBackup="false"` and removed unused `RECEIVE_BOOT_COMPLETED`.
3. **Backup rule exclusions hardened** (`backup_rules.xml`, `data_extraction_rules.xml`): Added `path="."` excludes for `file`, `external`, `device_root`, `device_file`, `device_database`, and `device_sharedpref` (plus explicit `backups` folder exclude).
4. **No-op daily background job removed**: Deleted `BootReceiver.kt` and `ReminderWorker.kt`, removed the manifest receiver and ProGuard keep entries, and cancelled legacy `SpendSenseReminderWork` in `MainActivity.java`.
5. **Log PII redaction hardened** (`piiRedactor.ts`, `StorageAndSecurityLogic.kt`): Added redaction for UPI IDs, merchants, payees, shop names, and free-text notes (both regex and structured object keys).
6. **`v1Migration.ts` own-property checks**: Verified `Object.prototype.hasOwnProperty.call` at lines 219 and 252 is already safe under `tsconfig.json` `lib: ["ES2020"]` (no `Object.hasOwn` needed without bumping TS lib).
7. **Monthly budget helper consolidated**: Removed duplicate `src/features/home/monthlyBudget.ts` and updated `HomeStats.tsx` to use `src/features/budgets/monthlyBudget.ts` (`getMonthlyBudget`).
8. **UI regressions added to master QA**: Added `scripts/qa-ui-regressions.ts` to `scripts/run-all-qa.ts`.

### Owner Requests Completed (`HANDOFF.md` §3)
- **Schema migration `004_sms_links`**: Added nullable `linked_type` and `linked_id` columns + `idx_sms_inbox_linked` index to `sms_inbox` (idempotent via `PRAGMA table_info`). Preserved and validated on backup/restore in `exportImport.ts`.
- **Debit-to-person guard** (`repaymentMatch.ts`, `smsQueueSync.ts`): Bank debits matching a Lend contact, a personal UPI ID, or a plain 2–3 word person name are never auto-added as expenses — they wait in **Needs review**.
- **Atomic move & undo service** (`smsActivityService.ts`): Single-transaction `undoSmsEntry`, `ignoreSmsEntry`, `moveSmsEntryToLending`, `moveSmsEntryToExpense`, and `moveSmsEntryToRepayment`. Legacy unlinked rows match only when amount, date, and the `"Auto-added SMS"` note agree on **exactly one** expense; otherwise they return `ambiguous`.
- **SMS activity view** (`SmsActivityView.tsx`, `ExpensesScreen.tsx`): Added `Expenses | SMS` switch with pending badge, **Needs review** and **Added automatically** sections, inline person/loan pickers, paste box, and highlight rings for newly auto-added entries.
- **"View" button fixed** (`useSmsBackgroundSync.ts`, `NavShell.tsx`, `App.tsx`, `ExpensesScreen.tsx`): Tapping **View** on the auto-add notice closes open sheets and Settings, switches to `Expenses -> SMS -> Added automatically`, and passes `highlightIds` — even when already on Expenses.

### Version & Docs
- Bumped version from `2.13.1 (34)` to **`2.14.0 (35)`** (`android/app/build.gradle`, `package.json`, `src/core/version.ts`).
- Updated `CHANGELOG.md` and `README.md`.

## Verification Results (28 December 2026, Linux VM)

| Check | Result |
|---|---|
| `npm run lint` (chroma, no-fluff, type-scale, no-literals, no-console, `tsc --noEmit`) | **PASS** (0 violations, 0 errors) |
| `npm run build` | **PASS** |
| `npm run test:migrations` (v0→v4, seeded, crash rollback) | **PASS** |
| `npm run test:theme` (light, dark, system, black accent) | **PASS** |
| `npx tsx scripts/play-store/check-docs.ts` | **PASS** |
| `npx tsx scripts/stage3/static_security_battery_audit.ts` | **PASS** |
| `npm test` (Master QA, 5 sections, 207.02s) | **5 / 5 PASS** |
| — Unit test suites | **51 / 51 PASS** (incl. `smsActivity.test.ts` 21/21, `piiRedactor.test.ts` 32/32, `reminderSweep.test.ts` 13/13, `smsAuditRegressions.test.ts` 23/23, `backupContents.test.ts` 15/15) |
| — E2E suites | **6 / 6 PASS** (Q-3: **11 / 11**, Bug 12 fixed; Q-4: **19 / 19**) |
| — UI regressions (`scripts/qa-ui-regressions.ts`) | **12 / 12 PASS** (incl. SMS View button closes Settings & opens SMS activity) |
| — Accessibility (`Q-2` + `W3-T2`) | **2 / 2 PASS** (Q-2: **26 / 26**) |
| Android Gradle / Kotlin compile & JVM tests | **NOT RUN** (no Android SDK in this VM) |
| Release AAB R8 / 16 KB page alignment check | **NOT RUN** (requires Android CI or owner PC) |
| Real-phone device checklist (`docs/DEVICE_VERIFY_LATER.md`) | **NOT RUN** |

## Still Required Before Play Store Publish
1. Compile Android debug + release check (`./gradlew testDebugUnitTest lintDebug assembleDebug` and release R8/16 KB check) — verify `MainActivity.java` (WorkManager cancel), `AndroidManifest.xml`, `backup_rules.xml`, `data_extraction_rules.xml`, and `StorageAndSecurityLogic.kt`.
2. Retake Play Store screenshots and feature graphic for Sovane (`scripts/play-store/capture-store-screenshots.ts`, `render-feature-graphic.ts`).
3. Work through `docs/DEVICE_VERIFY_LATER.md` on a physical Android phone (SMS auto-add with a friend vs shop, move/undo, View button from Settings, emergency backup on crash screen).
4. Complete owner-only items from `HANDOFF.md` §7:
   - IP India trademark search for "Sovane" / "Solvane" (classes 9 and 36).
   - Host privacy page online and paste URL into Play Console.
   - Set public developer email in Play Console.
   - Record SMS demo video on a phone with a real bank SMS.
   - Fluent Hindi and Marathi review of `docs/play-store/listing.md`.
   - Confirm Google Play SMS policy allowance for "SMS-based money management".
   - If personal account created after 13 Nov 2023: run 14-day closed test with 12 testers.
   - Build signed AAB on owner PC after verifying which keystore `storeFile` points to.
