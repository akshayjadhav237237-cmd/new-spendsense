# SpendSense v2 — Known Issues, Operational Notes & Future Roadmap

**Version**: 2.6.0 (`versionCode 19`)  
**Date**: December 2026  
**Status**: All automated web, JVM, static Android, accessibility (`0` axe violations across 24 views), layout (`0` violations across 10 viewports / 3 scales), and button sweep (`122/122` controls, `0` failures) checks pass cleanly. Zero open P0/P1/P2 blocking defects in code. Real-device hardware checks remain `UNVERIFIED (no USB device)` and real legacy backup import is `BLOCKED` (no real backup file available; fixture suite `31/31` + E2E `11/11` passed).

---

## 1. Quality & Security Baseline

- **Open Blocking Code Defects**: 0 (`DEF-SEC-02` FileProvider scoping, Split Bug A, ConfirmDialog Bug B, targetSdk 35 edge-to-edge inset overlap, Settings scroll interference, row swipe conflicts, XP clutter, emoji/fluff copy, and legacy backup preview/dedupe/reconciliation are resolved).
- **Security & Network Isolation**: `android.permission.INTERNET` is explicitly removed via `tools:node="remove"` (verified by `aapt dump badging`); Android `FileProvider` is restricted strictly to private subdirectories (`receipts`, `backups`, `statements`, `shares`, `share_cache`) with zero broad external paths.
- **UI & Anti-Fluff Enforcement**: `npm run lint` enforces 20 OKLCH chroma checks, `check-no-fluff.ts` (zero emojis / slop icons / banned marketing copy), `check-type-scale.ts` (`12/13/16/22/32`px only), `check-no-literals.ts`, and `tsc --noEmit`.

---

## 2. Non-Blocking Operational & Scope Notes

### 2.1 Native SQLite vs. Web Preview Runtime
- **Android Runtime**: Uses native Android SQLite with Write-Ahead Logging (`WAL`) mode and OS-managed transaction integrity. Writes survive process termination (`am force-stop`) immediately.
- **Web Browser Runtime**: Uses `sql.js` (WebAssembly) backed by asynchronous IndexedDB snapshots (`saveStoreIfWeb()`). Force-terminating a browser tab before IndexedDB commit may drop the latest in-memory snapshot; native Android builds persist inside SQLite directly.

### 2.2 Unverified on Physical Phone (`UNVERIFIED — no USB device`)
Because no USB phone or emulator was attached during final `v2.3.0` packaging, the following device-only checks remain queued in [`docs/PHONE_TEST.md`](PHONE_TEST.md) and [`docs/DEVICE_VERIFY_LATER.md`](DEVICE_VERIFY_LATER.md):
- Physical `realme P1 Speed 5G` status bar / notch insets (`adb screencap -p`), `dumpsys gfxinfo`, cold start, and 20,000-event `monkey` stress
- Live carrier SMS broadcast delivery, dual-SIM multipart concatenation, OEM Doze / reboot reminder delivery
- Camera capture / Voice `SpeechRecognizer` offline pack interaction, Widget updates, Notification `RemoteInput`, and `FileProvider` OS share sheet
- In-place upgrade over existing `v2.2.3`/`v2.2.4` install and uninstall/reinstall restore on device
- New in 2.6.0, not yet tried on a phone: the SMS permission flow (disclosure, then Android prompt), compose-only reminders opening the SMS app and WhatsApp, the system contact picker, the new icon on different launchers, and behaviour on Android 16 now that the app targets API 36

### 2.3 Real Old App Backup Files (`BLOCKED`)
- No real old-app backup file was available on the build workstation during Phase 7–8. Format detection, deterministic deduplication, atomic rollback, and per-month/per-borrower reconciliation totals are implemented and verified against anonymized structural fixtures (`oldBackupImport.test.ts`, `verify_phase7_import.ts`), and queued in [`docs/PHONE_TEST.md`](PHONE_TEST.md) for testing with your actual backup file.

### 2.4 WorkManager Quiet Hours & Remainder Paise Rules
- Background reminders scheduled during nighttime quiet hours (`21:00` to `09:00`) are deferred by `ReminderWorker.kt` to trigger at `09:00` the next morning.
- Uneven bill splits assign the integer remainder paise deterministically to `USER_BORROWER_ID` so $\sum \text{participant\_shares} = \text{expense\_total}$ holds with zero float drift.

### 2.5 Voice Recognition Language Pack Requirement
- Android's native `SpeechRecognizer` requires an offline language pack under Android **Settings → System → Languages → On-device speech recognition**; otherwise SpendSense falls back to manual text entry inside the Voice sheet.

### 2.6 Legacy Backup XP Fields
- Importing v2.0.x–v2.2.x backups containing XP, level, or reward tables preserves all financial data (expenses, lendings, payments, borrowers, accounts, goals, recurring, budgets, receipts) and omits removed XP fields cleanly with an informational notice in the import preview modal.

---

## 3. Android Permissions Summary

- **Granted Optional Permissions**: `READ_SMS`, `RECEIVE_SMS`, `CAMERA`, `RECORD_AUDIO`, `POST_NOTIFICATIONS`, `VIBRATE`, `RECEIVE_BOOT_COMPLETED`, plus SDK-capped external storage (`READ_EXTERNAL_STORAGE` `maxSdkVersion="32"`, `WRITE_EXTERNAL_STORAGE` `maxSdkVersion="29"`).
- **Absent / Stripped**: `INTERNET`, `FOREGROUND_SERVICE`, `USE_BIOMETRIC`, `USE_FINGERPRINT`, `SCHEDULE_EXACT_ALARM`.
- **Backup Exclusions**: `backup_rules.xml` and `data_extraction_rules.xml` exclude `spendsense_v2*` SQLite files, `receipts/`, `logs/`, `SpendSensePrefs.xml`, and `SpendSensePrefs_de.xml` from OS cloud backups.

---

## 4. Future Enhancements (Post v2.3.0 Backlog)

1. **Biometric App Lock**: Local `BiometricPrompt` gate before displaying ledger balances.
2. **Additional Regional Speech Models**: Gujarati, Bengali, Tamil, Telugu, and Kannada patterns for voice parsing.
3. **Encrypted Backup Archives**: Optional password-based AES-256-GCM encryption for exported JSON bundles.
4. **Regional Bank SMS Templates**: Additional regex patterns beyond the 14 currently supported Indian banks and UPI providers.
