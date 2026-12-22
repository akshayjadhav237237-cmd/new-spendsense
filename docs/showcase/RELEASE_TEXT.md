# SpendSense v2.3.0 — Clean Build Release Notes

> **Historical record.** This describes an old version, when the app was called SpendSense (`com.spendsense.app`). The current app is Sovane (`com.sovane.app`). Checks still to do on a phone are in [DEVICE_VERIFY_LATER.md](../DEVICE_VERIFY_LATER.md).

**SpendSense v2.3.0** (`versionCode 16`) delivers system bar inset isolation (targetSdk 35 edge-to-edge fix), flat high-throughput rendering without blur or tab animation overhead, full-screen non-draggable **Settings**, handle-isolated **BottomSheets**, accessible 3-dot row action menus (`RowActionMenu`), stripped XP/slop clutter with clean consecutive-day **Streak** tracking, bundled Material Symbols Outlined icons, and a preview/reconciliation pipeline for legacy JSON backup imports. Ships signed APKs with `android.permission.INTERNET` stripped.

---

## Downloads & SHA-256 Checksums

> Verify every sideloaded APK against `release/SHA256SUMS.txt` before installing.

| APK File | Target Architecture | File Size | SHA-256 Checksum |
| :--- | :--- | :--- | :--- |
| **`spendsense-2.3.0-arm64-v8a.apk`** *(Recommended)* | 64-bit ARM (most modern Android phones) | 11.42 MB (`11,417,210` bytes) | `72f6c09ea3c6c549e880783b1f909756ead509129b6a4870cf7de46f4310d13b` |
| **`spendsense-2.3.0-armeabi-v7a.apk`** | 32-bit ARM (legacy devices) | 10.21 MB (`10,214,866` bytes) | `e404f3f6c7147339b293a1b0ee37070ab601182efff2d128a2346216c2186cae` |
| **`spendsense-2.3.0-universal.apk`** | All ABIs (ARM64, ARMv7, x86_64) | 29.94 MB (`29,936,368` bytes) | `0b24cbe8b259a17cbe2e45b0f7ade86f751ab6d349802d2361732bbc0994074f` |

Verify checksum on macOS / Linux / Windows PowerShell:

```bash
# Linux / macOS
sha256sum -c release/SHA256SUMS.txt --ignore-missing

# Windows PowerShell
Get-FileHash release\spendsense-2.3.0-arm64-v8a.apk -Algorithm SHA256
```

---

## Highlights in v2.3.0

- **Edge-to-Edge Status Bar & Display Cutout Fix**: Fixed Android 15 / API 35 `adjustMarginsForEdgeToEdge="disable"` + `ime()` omission in `@capacitor/android@7.6.10` via `WindowInsetsLogic` (`systemBars | displayCutout | ime`), `LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES`, dynamic bar icon theme sync (`ThemeJavascriptInterface`), unlocked landscape/tablet orientation, and unified `--ss-inset-*` CSS variables.
- **Performance & Flat Surfaces**: Removed all `backdrop-filter` blur utilities, glow shadows, animated blobs, scroll-linked header collapse, tab-switch `AnimatePresence`, and horizontal row `drag="x"` listeners; added SWR `queryCache`, 50-row pagination with `content-visibility: auto`, lazy sheet/chart loading, and O(N) Home chart bucketing (`955,717 B -> 428,541 B` max JS chunk, 1x CPU max frame `16.8ms`, 6x CPU `tabSwitches50` max long task `1,948ms -> 293ms`, 5,000-row 100-cycle memory delta `+1.09 MB`).
- **Full-Screen Settings & Sheet Scroll Isolation**: Moved **Settings** out of `BottomSheet` into a full-screen page with one `overflow-y:auto` container (`6` concise sections, `Advanced` at bottom, zero description paragraphs). Restricted `BottomSheet` drag-to-dismiss strictly to the handle/header strip (`dragListener={false}`).
- **Row Action Menus, Streak & No-Slop Design**: Replaced all row swipe handlers with `touch-pan-y` and `>= 44x44` 3-dot `RowActionMenu` controls; removed XP/levels/rewards/confetti while keeping consecutive-day **Streak** tracking (`HomeHeader`); replaced Phosphor icons and all emojis/slop copy with bundled `@material-symbols/svg-400` Outlined (20/24px), 5-step typography (`12/13/16/22/32`px), and automated `check-no-fluff.ts` enforcement.
- **Legacy JSON Backup Preview & Reconciliation**: Automatic format detection (`v1_legacy` / `v2_backup`) with preview dialog (counts, date range, duplicate detection, per-month & per-borrower reconciliation totals, missing category creation, and single atomic `runInTransaction` merge with deterministic FNV-1a deduplication).
- **Accessibility, Layout & Native Safety**: 0 `axe-core` violations across 24 Light/Dark views (`26/26` manual pixel contrast checks), `0` `layout_lint` violations across 10 viewports / 3 scales / extreme & empty states, `122/122` interactive controls passing `button_sweep`, `26/26` JS unit suites, `22/22` JVM unit tests, and `0` `lintRelease` errors.

---

## Sideload Installation Steps

1. Download **`spendsense-2.3.0-arm64-v8a.apk`** (or `spendsense-2.3.0-universal.apk` if unsure of your CPU architecture) to your Android device.
2. Verify its SHA-256 digest matches the table above.
3. Open the downloaded `.apk` file; when prompted, tap **Settings → Allow from this source** for your browser or file manager.
4. Tap **Install** (or **Update** when upgrading over an existing SpendSense v2.x install — all SQLite rows and receipt photos are preserved automatically).
5. Launch **SpendSense** — no account sign-up or internet connection required.

---

## Unverified on Physical Device & Blocked Items

- **Unverified on Hardware (`UNVERIFIED — no USB device`)**: Physical phone testing over USB (`realme P1 Speed 5G` insets/screencap, `dumpsys gfxinfo`, live force-stop persistence, carrier SMS broadcast, WorkManager reboot/Doze delivery, Camera OCR, Voice offline pack, AppWidget, Notification `RemoteInput`, OS `FileProvider` share sheet, and `monkey 20000`) was not executed in this build session because no USB phone was attached; steps are listed in [`docs/DEVICE_VERIFY_LATER.md`](../DEVICE_VERIFY_LATER.md).
- **Old User JSON Backup File (`BLOCKED`)**: No real old-app backup file was available on the build workstation during Phase 7–8, so testing with your real legacy export file is queued in `DEVICE_VERIFY_LATER.md` (anonymized fixture tests passed 31/31 unit + 11/11 Playwright).
