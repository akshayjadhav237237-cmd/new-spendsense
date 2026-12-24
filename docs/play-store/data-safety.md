# Data safety worksheet · 2.13.0

**Hold submission until a Play-installed build confirms the provider behavior below.** The prior unconditional “no data” declaration is unsafe. Google requires evaluation across distributed versions, regions and embedded SDKs. [Play form definitions and payment FAQ](https://support.google.com/googleplay/android-developer/answer/10787469)

## Release manifest

The release merge includes READ_SMS, RECEIVE_SMS, RECORD_AUDIO, CAMERA, POST_NOTIFICATIONS, VIBRATE, RECEIVE_BOOT_COMPLETED, READ_EXTERNAL_STORAGE through API 32, WRITE_EXTERNAL_STORAGE through API 29, WAKE_LOCK, ACCESS_NETWORK_STATE, an app-scoped receiver permission and com.android.vending.BILLING. INTERNET is removed. The network-state permission only reports connectivity. Google Play and the speech provider run separately and can go online.

## Proposed Console entries

| Question | Answer to validate |
|---|---|
| Collect or share required data types | Yes, provisionally account for external processing below. Remove rows only with evidence for the exact release. |
| Account creation | No SpendSense account. Google Play manages its own account. |
| Encrypted in transit | Do not claim Yes until all providers guarantee transport encryption. Verify or restrict unsupported providers before launch. |
| Deletion request | No dedicated online deletion workflow. Local erase under Settings → Advanced. Contact appears in the privacy policy. |
| Independent security review or UPI payment badge | No to both. Reading alerts does not initiate payments. |

| Data type | Collection / sharing | Required and purpose | Verify before filing |
|---|---|---|---|
| Audio files → Voice or sound recordings | Treat as collected when a provider processes audio remotely. User-requested transfer following clear disclosure can qualify for the sharing exception. | Optional, app functionality | [SpeechRecognizer](https://developer.android.com/reference/android/speech/SpeechRecognizer) can stream audio. Check provider terms. Do not assume ephemeral use. |
| Financial info → Purchase history | Count as collected if purchase records are received off device by the developer or sent by the integration. No independent onward sharing. | Optional, app functionality | Billing 8.3.0 queries and acknowledges purchases via Play. Check order visibility and SDK disclosures. Play handles payment credentials directly under its own terms. Do not select card data solely for that transaction. |
| App info and performance → Diagnostics and Device or other IDs | Declare collected if SDK telemetry leaves the device. Check provider purposes before selecting a sharing exception. | Analytics, check if optional use is limited to receipt scanning | [ML Kit disclosure](https://developers.google.com/ml-kit/android-data-disclosure) lists installation IDs, device and app details, events and timings even for bundled models. Verify transmission, encryption and retention in this configuration. |
| Reviews | Play receives voluntary reviews in its own dialog. No rating or comment goes through SpendSense. | Optional | [In-App Review](https://developer.android.com/guide/playcore/in-app-review) 2.0.2, check submission in the Play track. |
| Bank SMS, ledger, contacts, photos, notes, chat, local error logs | No collection for processing confined to this device. No automatic developer sharing. | Local features | Explicit user-directed transfers to another app can qualify for the sharing exception. Check real exports and scheduled backup destination. |

For each retained row verify whether the receiving service acts independently, whether processing is ephemeral and whether it runs before the user opts in. If every operation is local or falls under an applicable exception for both collection and sharing, answer **No** and omit the conditional questions. Save SDK evidence with the release decision.
