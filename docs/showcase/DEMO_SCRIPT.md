# SpendSense v2.2.7 — Demo Walkthrough Script

> **Historical record.** This describes an old version, when the app was called SpendSense (`com.spendsense.app`). The current app is Sovane (`com.sovane.app`). Checks still to do on a phone are in [DEVICE_VERIFY_LATER.md](../DEVICE_VERIFY_LATER.md).

**Recorded Duration:** ~21 seconds (`432x932`, 15 fps MP4; `300x647`, 10 fps palette GIF < 8 MB)  
**Visual Theme:** Apple iOS 26 / macOS Tahoe Liquid Glass (Light → Dark runtime switch)  
**Environment:** Headless Google Chrome (`432x932`) via Playwright CDP Screencast + FFmpeg with Showcase Synthetic Status Bar (`12:00`, Full Signal/Battery) & Offline Seeded SQLite Database  

---

## Timeline & Beats

| Scene | Flow | Action & Key Highlight |
| :--- | :--- | :--- |
| **1. Home Dashboard** | Initial view | Launch on Home tab in **Liquid Glass Light** mode. Highlights Monthly Budget Allowance (`₹16,598 / ₹45,000`), Safe to Spend Today (`₹1,183 / day`), Streak XP chip, and Quick Actions. |
| **2. Voice Entry (Text Fallback)** | Expenses FAB → Voice Entry | Enter *"200 chai via UPI"* in offline phrase fallback (`#voice-manual-input`) → parse instant preview (`₹200 • chai • UPI`). |
| **3. Offline Receipt Scan (OCR)** | Add Sheet → Scan Receipt | Run sample **Google ML Kit OCR** preset → review extracted total & category → tap **Apply to Expense** → **Record Expense**. |
| **4. Expenses Feed** | Expenses Tab | Inspect updated chronological expense rows with Receipt and Split pills. |
| **5. Lend & Partial Payment** | Lend Tab → Payment Sheet | View Rahul Sharma's loan (`40% returned`) → tap `+ Payment` → choose **₹1,000** quick chip → tap **Confirm Settlement** for immediate UI + SQLite update. |
| **6. Summary & chat** | Summary / Chat tabs | Switch to **Summary**, then ask a question in **Chat**. |
| **7. Instant Theme Toggle** | Settings → Dark | Open **Settings** → toggle **Appearance** from **Light** to **Dark** → close Settings to reveal Dark Home dashboard. |

---

## Outputs
- **Full MP4 Recording:** `docs/showcase/spendsense-demo.mp4` (`1.01 MB`)
- **Trimmed GitHub Preview GIF (< 8 MB):** `docs/showcase/spendsense-demo.gif` (`4.17 MB`)
- **Generator Script:** `scripts/stage5/generate_showcase.ts`
