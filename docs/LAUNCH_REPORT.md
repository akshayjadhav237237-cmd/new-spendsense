# SpendSense 2.13.0 launch audit

**No-go for production.** The local release checks are green for the signed Play test-track candidate. Production still needs a Play-installed device run, SMS permission approval, final Data safety answers and the public privacy URL. The proposed title also needs a naming decision because another Play listing already uses SpendSense.

## Release verification

| Check | Baseline 2.12.0 | Candidate 2.13.0 |
|---|---|---|
| Lint and builds | Lint clean and Vite build succeeded | Lint and production build succeeded |
| Master QA | Sections Passed 4 / 4 | Sections Passed 4 / 4 (132.24 s). Unit 33 / 33, E2E 6 / 6 |
| Migration suite | ? | 3 / 3, including interrupted recovery |
| Theme matrix | All token and contrast checks passed | All token and contrast checks passed |
| npm audit | 0 vulnerabilities | 0 vulnerabilities |
| Initial JS | 358.64 kB, gzip 110.52 kB | 372.77 kB, gzip 115.36 kB |
| Signed AAB | 33,746,653 bytes | 33,993,851 bytes |
| Universal debug APK | 40,675,986 bytes | Existing baseline artifact |

The first two candidate runs returned 3 / 4. One found a heatmap status assertion that did not wait for the privacy update. The second overlapped the isolated baseline and collided on the Chrome preview port. The final run used the corrected behavior check and an exclusive preview port. The Android bundle signature verified. The local JDK reported that it does not trust the upload certificate chain.

## Architecture and audit coverage

React 18, TypeScript, Vite and Tailwind run inside Capacitor 7 with Kotlin and Java bridges. SQLite provides native storage and sql.js backs browser tests. Home, Expenses, Lend, Summary and Chat are primary tabs. Settings contains permissions and data management. Native integrations include bundled ML Kit OCR, Android speech, SMS receivers, system contacts and photo pickers, WorkManager, widgets, downloads and sharing. Compile and target SDK are 36. Release uses R8 and resource shrinking.

The reviewed secret patterns found zero matching tracked files under app and script paths. The source scan and QA cover offline fetch behavior, internal receivers, backup exclusions, parser logic and imports. Legacy storage permissions remain capped at API 29 to support older Downloads paths. Camera, microphone and notification permissions support user-facing features. The app excludes Internet, SMS sending, contacts reading, phone state, biometric and exact alarm permissions from its merged release. Review and Billing use Google Play's separate service. Speech may use its own provider after explicit user action. Chat uses deterministic rules, outside the scope of Play's generative AI policy. [Google Play AI-generated content policy](https://support.google.com/googleplay/android-developer/answer/13985936)

The ELF checker reports 16,384-byte alignment for all four 64-bit libraries. Two 32-bit ML Kit builds still report 4,096 bytes. They remain for 32-bit devices and are outside Play's 64-bit requirement. Legacy compressed JNI packaging avoids the uncompressed APK ZIP alignment condition. The verifier checks ELF and manifest separately. Confirm a real test-track installation on 16 KB hardware. [Android page-size guidance](https://developer.android.com/guide/practices/page-sizes)

Billing 8.3.0 adds the Play BILLING permission. Review 2.0.2 runs through Play. The final merged app has no INTERNET permission. The free tier retains SMS tracking, manual entry, budgets, PNG statements, manual backup and existing cash and wallet controls. Pro gates advanced summary insights and charts, PDF sharing and scheduled backups when opening the app. Local cached entitlement and Play acknowledgement need license-test verification. If acknowledgement fails, foregrounding the app or restoring purchases retries it. [Play Billing integration](https://developer.android.com/google/play/billing/integrate) ? [Play In-App Review](https://developer.android.com/guide/playcore/in-app-review)

Chrome desktop baseline measured 101-207 ms from main start to Home rendered across eight launches. In the final spot checks at 320 and 430 CSS px, the same startup interval measured 62-79 ms at normal speed and 365-371 ms at 4x CPU slowdown. With 120 seeded expenses, the first row became visible 36-42 ms after the tab click returned at normal speed and 211-228 ms at 4x. The desktop baseline used a separate run, so these measurements do not establish a speedup. Scroll frame pacing and physical-device performance remain unmeasured.

## Changes and regression coverage

| Commits | Coverage |
|---|---|
| 19c6f8e, 1d35761, de942f4 | SMS disclosure, manual paste, guarded queue writes, removal of stored full message text and diagnostics redaction. Tests cover paste, SMS sync and rolling logs. |
| 5888939, e0b462a | Split and subscription backups, bounded restore, paise math, grouped payments and recurring catch-up. Covered by Q-6 and scripts/qa-launch-money.ts. |
| 2a34b8a | Calendar contrast, amount masking, narrow Expenses layout and voice opt-in. Q-3 and Q-4 exercise Chrome behavior. |
| 5e47470, 614af2a, ba6692b, 2419851 | Android safeguards, 2.13.0 (33), Pro and shared credits. scripts/verify-release.py verifies the merged manifest and ABI alignment. |
| 45551eb, 41d725d, 656c504 | In-app policy, Vercel-ready policy page, declarations, localized listings and refreshed store artwork. |

## Open findings

- **Critical.** None confirmed in automated checks.
- **High.** Run the device checklist, including Play Billing pending, restore and refund paths, SMS delivery, restricted permission review and 16 KB boot. Confirm speech and SDK handling before certifying Data safety. Verify reviewer access to paid features.
- **Medium.** Confirm old Android Downloads and picker behavior after narrowing storage permissions. Decide the final store title. Complete long-list frame pacing, battery and real device accessibility checks.
- **Low.** Dead-code candidates were not deleted without cross-checking native and QA references. An exhaustive visual pass across every sheet, amount mask, width and edge case remains open.

## Play Console handoff

1. Complete the [device checklist](DEVICE_VERIFY_LATER.md) and record the [SMS reviewer demo](play-store/sms-permission-declaration.md).
2. Deploy [the static privacy policy](play-store/privacy-policy/) to a public HTTPS URL. Enter it in Console and verify signed-out access.
3. Upload the signed AAB to internal testing, configure one-time product spendsense_pro with licensed testers, and supply reviewer access. Work through the [Console guide](play-store/README.md), including SMS, Data safety, financial features, IARC and localized listings.
4. If the account needs closed testing for production access, keep 12 testers continuously opted in for at least 14 days and collect feedback using the [tester template](play-store/tester-feedback.md).
