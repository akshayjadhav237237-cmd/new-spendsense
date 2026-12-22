# SpendSense — Android Compatibility & Version Matrix (Stage 2)

> **Historical record.** This describes an old version, when the app was called SpendSense (`com.spendsense.app`). The current app is Sovane (`com.sovane.app`). Checks still to do on a phone are in [DEVICE_VERIFY_LATER.md](DEVICE_VERIFY_LATER.md).

> **Policy:** Under the No-Emulator Overnight Rule, runtime compatibility across physical Android API levels was NOT executed on emulators or physical devices here. Android SDK manifest, permissions, flags, and API-level checks (`NewApi`, `MissingPermission`, `UnspecifiedImmutableFlag`, `ExportedReceiver`, `ScopedStorage`) were verified statically via Android Lint (`.\gradlew.bat lintDebug`, 0 errors) and `aapt dump badging` / `aapt dump xmltree`, while all UI, responsiveness, localization, timezone, SQLite migration, and accessibility matrices were verified in headless Google Chrome via Playwright (`workers=1`) and `sql.js`. Runtime OS behaviors below are explicitly marked **`UNVERIFIED ON DEVICE`** and tracked in [`DEVICE_VERIFY_LATER.md`](DEVICE_VERIFY_LATER.md).

---

## 1. Static Manifest, SDK & Permission Audit (`v2.2.3` / Stage 2)

Checked on `android/app/build/outputs/apk/debug/app-arm64-v8a-debug.apk` via `aapt.exe dump badging` & `aapt.exe dump xmltree` and `.\gradlew.bat lintDebug`:

- **Package & SDK Targets:** `package='com.spendsense.app'`, `versionCode='8'`, `versionName='2.2.3'`, `sdkVersion='23'` (Android 6.0 Marshmallow), `targetSdkVersion='35'` (Android 15).
- **Android Lint Result:** `0 errors` (`windowLightNavigationBar` gated in `values-v27/styles.xml` & `values-night-v27/styles.xml`; `<uses-feature android:name="android.hardware.telephony" android:required="false" />` & `<uses-feature android:name="android.hardware.camera" android:required="false" />` declared).
- **Network & Cleartext Security:** Zero `android.permission.INTERNET` (`tools:node="remove"` enforced on merged manifest), zero `android.permission.SCHEDULE_EXACT_ALARM`, `usesCleartextTraffic=false`.
- **Scoped Storage Declarations:** `READ_EXTERNAL_STORAGE` capped at `maxSdkVersion="32"`, `WRITE_EXTERNAL_STORAGE` capped at `maxSdkVersion="29"`, `READ_MEDIA_IMAGES` declared for Android 13+ gallery access, `FileProvider` scoped via `res/xml/file_paths.xml`.

---

## 2. Android API Level Risk Matrix (API 29 – API 35)

| Android API | Version | Key Platform Behavior & Code Guard | Static Status | Runtime Device Status |
| :--- | :--- | :--- | :--- | :--- |
| **API 29** | Android 10 | Scoped storage transition; `MediaStore` / `Documents` SAF backup & legacy `WRITE_EXTERNAL_STORAGE` (`maxSdkVersion=29`) fallback. `Environment.getExternalStoragePublicDirectory(Documents)` vs SAF URI handling. | Verified via Lint & static XML checks | `UNVERIFIED ON DEVICE` |
| **API 31–32** | Android 12/12L | `PendingIntent` mutability enforcement (`FLAG_IMMUTABLE` on notification/widget taps, `FLAG_MUTABLE` exclusively on `RemoteInput` quick-add action); `<queries>` package visibility for WhatsApp (`com.whatsapp`, `com.whatsapp.w4b`) & Speech Recognition. | Verified via Lint `UnspecifiedImmutableFlag` & `Stage1S8S9WidgetQuickAddTest` | `UNVERIFIED ON DEVICE` |
| **API 33** | Android 13 | Runtime `POST_NOTIFICATIONS` permission for reminder/quick-add notifications; `READ_MEDIA_IMAGES` replacing `READ_EXTERNAL_STORAGE`; per-app/predictive back opt-in. | Verified via manifest + `Stage1S8S9WidgetQuickAddTest` | `UNVERIFIED ON DEVICE` |
| **API 34** | Android 14 | Strict background FGS/alarm restrictions (no `FOREGROUND_SERVICE` or `SCHEDULE_EXACT_ALARM` used; `WorkManager` periodic jobs `>= 24h`); `RECEIVER_EXPORTED` / `RECEIVER_NOT_EXPORTED` enforcement. | Verified via Lint `ExportedReceiver` & WorkManager audit | `UNVERIFIED ON DEVICE` |
| **API 35** | Android 15 | Edge-to-edge system bar enforcement (`targetSdk 35`), predictive back gesture animation (`OnBackPressedCallback`), 16 KB page-size / Play policy readiness. | Verified via `targetSdk 35` compile, Lint `0 errors`, and Chrome theme luminance checks | `UNVERIFIED ON DEVICE` |

---

## 3. SQLite Schema Migration & Upgrade Matrix (`sql.js`)

Executed via `npx tsx scripts/stage2/migration_upgrade_test.ts` across exact historical schemas extracted from git tags:

| Upgrade Path / Scenario | Seeded State Verified | Outcome |
| :--- | :--- | :--- |
| `v2.0.1` -> `v2.1.0` -> `v2.2.1` -> `v2.2.3` -> `HEAD` (v9) | 500 expenses, 40 lendings (15 settled, 15 partial payments), 30 JPEG receipts with SHA-256 checksums, legacy palette (`sage-light`, `midnight-dark`) -> mapped to `light`/`dark` | **PASS** (0 row loss, all sums & partial balances intact, 30/30 receipt SHA-256 unchanged) |
| Empty DB -> `HEAD` | Fresh schema creation + seed settings | **PASS** |
| Interrupted Mid-Migration Crash Recovery | Simulated abort mid-migration + pre-migration backup snapshot restore (`restorePreMigrationBackup`) | **PASS** (zero partial corruption, full rollback parity) |

---

## 4. Chrome Responsive, Accessibility, Localization & Low-End Matrix (`scripts/stage2/compat_matrix_playwright.ts`)

Executed in headless Google Chrome (`workers=1`):

- **Viewport & Font-Scale Profiles (8/8 PASS, `0px` horizontal overflow):** `360x640` (`1.0x`, `1.3x`, `1.5x`), `390x844` (`1.0x`), `411x891` (`1.0x`), `430x932` (`1.3x`), `800x1280` tablet (`1.0x`, `1.3x`). Fixed `HomeHeader` `w-[44px] h-[44px]` + `flex-wrap` and `ExpensesList` monthly total header wrapping.
- **Accessibility (`axe-core` WCAG 2.1 AA, 12/12 Light & Dark PASS):** 0 serious/critical violations across Home, Expenses, Lend, Summary, Chat, and Settings (`minNavTarget = 48px`, ordered headings, currency `aria-label` attributes verified).
- **Locales & RTL (`4/4 PASS`):** `en-IN`, `hi-IN`, `en-US`, and Arabic RTL (`dir="rtl"`, `0px` horizontal overflow).
- **Timezone Safety:** `UTC-12` and `UTC+14` shifts preserve streak calculations and recurring expense due dates without off-by-one corruption.
- **Low-End Hardware Proxy (`5,012` expenses, `4x` CPU throttle):** Low-end blur-to-solid fallback engaged (`--blur-amount: 0px`), `coldLoadMs = 2064ms`, `scrollP95 = 49ms`, `jankyFrames = 0/25 (0%)`.
