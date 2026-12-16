# SpendSense v2.3.0 — Physical Phone Verification Sheet

**Device**: 1 USB-connected physical Android phone (e.g., `realme P1 Speed 5G`, no emulator)  
**APK**: `release/spendsense-2.3.0-arm64-v8a.apk` (`versionCode 16`) — verify hash in `release/SHA256SUMS.txt` first. (Use `.dev` APK for isolated dev testing over USB without touching personal data.)  
**Pre-Test Clean Log**: `adb logcat -c`  
**Failure Capture Command**: `adb logcat -d *:E | findstr spendsense`  
**One-Line Bug-Report Template**: `<test-id> | <steps> | <expected> | <actual> | <logcat lines>`

---

### (0) Write-Path Smoke (Force-Stop Persistence) *(UNVERIFIED ON DEVICE — Risk: Critical)*
Run each write, execute `adb shell am force-stop com.spendsense.app`, reopen SpendSense, and verify persistence (`[ ] PASS` / `[ ] FAIL`):
1. **Add Expense**: Add `₹250` Food expense -> force-stop & reopen -> expense + updated wallet balance persist. `[ ] PASS` `[ ] FAIL`
2. **Add Lending**: Record `₹500` loan lent to a friend -> force-stop & reopen -> loan present on **Lend** tab. `[ ] PASS` `[ ] FAIL`
3. **Record Payment**: Record `₹200` partial payment on that loan -> force-stop & reopen -> `₹300` remaining & payment row present. `[ ] PASS` `[ ] FAIL`
4. **Split Expense**: Tap `⋮` (`Actions`) on an expense -> **Split with friends** -> split equally -> force-stop & reopen -> split badge + linked loan present. `[ ] PASS` `[ ] FAIL`
5. **Account Transfer**: Open **Settings → Money & Wallets** -> transfer `₹300` between 2 accounts -> force-stop & reopen -> both balances + transfer history match. `[ ] PASS` `[ ] FAIL`

---

### (a) Upgrade Over v2.2.3 / v2.2.4 / v2.2.10 Data *(UNVERIFIED ON DEVICE — Risk: Critical)*
- **Steps**: Ensure prior v2.x version has >= 5 expenses, 2 peer loans (1 partial payment), and >= 1 receipt image. Run `adb install -r release/spendsense-2.3.0-arm64-v8a.apk`, open SpendSense, inspect **Expenses**, **Lend**, Home **Streak**, and an existing receipt photo.
- **Expected**: In-place upgrade preserves every transaction, partial payment balance, and receipt photo intact without wipe or crash.
- **Result**: `[ ] PASS`  `[ ] FAIL`

### (b) Legacy Old-App JSON Import & Reconciliation *(BLOCKED IN CI — UNVERIFIED ON DEVICE — Risk: Critical)*
- **Steps**: Open **Settings → Backup & Restore → Restore from File**, pick your real old-app JSON file (`OldAppBackup/*.json`). Inspect counts, date range, duplicates, per-month/per-borrower totals, and unmappable notices. Tap **Import**, then tap **Restore from File** a second time with the same file.
- **Expected**: Totals match source records exactly; second preview shows 100% duplicates and adds `0` duplicate rows; aborting/invalid JSON preserves DB untouched.
- **Result**: `[ ] PASS`  `[ ] FAIL`

### (c) Backup, Uninstall, Reinstall, Restore *(UNVERIFIED ON DEVICE — Risk: Critical)*
- **Steps**: Open **Settings → Backup & Restore**, create & export a JSON backup bundle, record Expenses/Lendings/Payments/Receipts counts. Uninstall SpendSense (`adb uninstall com.spendsense.app`), reinstall `release/spendsense-2.3.0-arm64-v8a.apk`, finish single-step setup, and restore the exported JSON.
- **Expected**: Restored row counts, loan statuses, and receipts match pre-uninstall counts with `0` errors.
- **Result**: `[ ] PASS`  `[ ] FAIL`

### (d) Split Bill Create, Edit & Undo Across App Kill *(UNVERIFIED ON DEVICE — Risk: Critical)*
- **Steps**: On **Expenses**, tap `⋮` -> **Split with friends** -> select 1 friend -> **Confirm** (`Split • 2 people` badge appears). Force-stop & reopen -> verify badge + **Lend** row. Tap badge -> add a 2nd friend -> **Update Split** (`Split • 3 people`). Reopen badge -> **Undo Split** -> confirm `"Undo Expense Split?"` dialog above sheet -> **Undo Split**. Force-stop & reopen.
- **Expected**: Split create/edit/undo save atomically, badge updates immediately without reload and survives force-stop, and ConfirmDialog renders cleanly above the sheet.
- **Result**: `[ ] PASS`  `[ ] FAIL`

### (e) Status Bar, Punch-Hole Cutout & Rotation Layout *(UNVERIFIED ON DEVICE — Risk: High)*
- **Steps**: Open SpendSense in **Light** and **Dark** appearance in **Portrait** and **Landscape** (`adb exec-out screencap -p`), plus toggle Android system Dark theme while open. Also open **Settings** and scroll rapidly up/down (`Settings` -> scroll to bottom -> scroll up).
- **Expected**: Clock, battery icon, and punch-hole area remain unobstructed on top bar; status/nav icons contrast cleanly in both modes; **Settings** scrolls inside one vertical container without sliding down out of view; `dumpsys gfxinfo` shows smooth frame pacing (`<= 5%` slow frames).
- **Result**: `[ ] PASS`  `[ ] FAIL`

### (f) Settings & Sheet Confirm Dialogs + Back Priority *(UNVERIFIED ON DEVICE — Risk: High)*
- **Steps**: Open **Settings → Backup & Restore** (restore/delete confirm), **Settings → Advanced → Diagnostics** / **Reminders → History → Clear History**, **Settings → Money & Wallets → Delete Wallet**, and loan `⋮` **Edit → Delete Loan**. Press Android Back once while each confirm dialog is open.
- **Expected**: ConfirmDialog renders above every sheet (`Delete`/`Restore`/`Clear History` tappable without blockage); first Back closes only the confirm dialog; subsequent Back unwinds sheet, then Settings/tabs to Home, then exits.
- **Result**: `[ ] PASS`  `[ ] FAIL`

### (g) Real SMS Parsing & Deduplication *(UNVERIFIED ON DEVICE — Risk: High)*
- **Steps**: Grant SMS permissions when prompted. Send 3 bank/UPI-format SMS (`Rs.450.00 debited from A/c XX1234 at SWIGGY`, `INR 1,200 spent via UBER`, `Rs.500.00 credited by RAHUL`), resend 1 duplicate, and send 1 OTP (`123456 is your OTP`). Open **SMS Inbox** (or **Rescan**).
- **Expected**: Exactly 3 bank alerts appear with `0` duplicates, `0` OTP false positives, and no raw SMS body leaked in **Settings → Advanced → Export Logs**.
- **Result**: `[ ] PASS`  `[ ] FAIL`

### (h) Reminder Notification Across Reboot & Force-Stop *(UNVERIFIED ON DEVICE — Risk: High)*
- **Steps**: Grant notifications permission; schedule a loan reminder (test outside 21:00–09:00 quiet hours). Run `adb shell am force-stop com.spendsense.app`, reboot phone, unlock screen, inspect `adb shell dumpsys jobscheduler | findstr spendsense`, and confirm notification fires.
- **Expected**: Scheduled WorkManager task survives force-stop + reboot and delivers notification cleanly.
- **Result**: `[ ] PASS`  `[ ] FAIL`

### (i) Rapid Open/Close Every Sheet × 20 & Theme Flip *(UNVERIFIED ON DEVICE — Risk: High)*
- **Steps**: Open & close **Settings**, **Add Expense**, **Add Loan**, **Record Payment**, and **Split Bill** **20 times** rapidly alternating Close, backdrop tap, and Back; flip Dark/Light while a sheet is open. Tap nav tabs immediately after each close. Focus bottom inputs with soft keyboard open across all sheets.
- **Expected**: Zero stuck overlays, first-tap response on underlying tabs, sharp flat contrast in both themes, and focused inputs/submit buttons visible above keyboard.
- **Result**: `[ ] PASS`  `[ ] FAIL`

### (j) Camera Receipt Scan, Voice Entry & Share/Export Smoke *(UNVERIFIED ON DEVICE — Risk: High)*
- **Steps**: Capture a receipt photo in **Add Expense → Camera** -> force-stop -> view receipt photo; test **Voice Entry** (*"150 coffee UPI"*); test all `FileProvider` shares (**Export Data JSON**, **Save Backup → Share Backup**, **Lend Statement PDF/PNG Share**, **Weekly Recap PNG Share**, **Export Diagnostic Logs .txt**, **WhatsApp Remind**). Confirm `adb logcat -d *:E` has zero `SecurityException` or `IllegalArgumentException`.
- **Expected**: Upright photo + OCR + voice parse persist; every shared file opens non-empty in the target app with zero `FileUriExposedException` or FATAL errors (plus run `adb shell monkey -p com.spendsense.app.dev --throttle 300 -v 20000` on `.dev` build).
- **Result**: `[ ] PASS`  `[ ] FAIL`
