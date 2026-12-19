# Publishing SpendSense on Google Play

Everything needed for the Play Console, in the order you'll need it.

| File | What it's for |
|---|---|
| [listing.md](listing.md) | App name, descriptions, category, privacy policy URL |
| [data-safety.md](data-safety.md) | Data safety form answers |
| [sms-permission-declaration.md](sms-permission-declaration.md) | SMS declaration text and demo video script |
| `icon-512.png`, `feature-graphic.png`, `screenshots/` | Store graphics |
| [../../PRIVACY.md](../../PRIVACY.md) | Privacy policy (link to it from the listing) |

## Before you start

- **Personal developer accounts need a closed test first.** If your Play developer account is a personal one created after November 2023, Google requires a closed test with at least 12 testers who stay opted in for 14 days in a row before you can apply for production. Ask friends early. Organization accounts skip this.
- **Fill in your contact email.** Search the docs for `[your contact email]` and `[Your name]` and replace them, including in `PRIVACY.md`. Push that change, because the privacy policy URL points at the file on GitHub.

## 1. Build the signed bundle (on your PC)

Play needs an `.aab`, signed with your upload key. Your keystore (`spendsense-release.jks`) and `android/keystore.properties` stay on your PC. Never commit them or paste them anywhere.

```bash
git pull
```

```bash
npm ci
```

```bash
npm run build
```

```bash
npx cap sync android
```

```bash
cd android && ./gradlew bundleRelease
```

(On Windows use `gradlew.bat bundleRelease`.)

The bundle is at `android/app/build/outputs/bundle/release/app-release.aab`.

Each upload needs a higher `versionCode`. `npx tsx scripts/bump-version.ts patch` bumps it for you.

When Console offers **Play App Signing**, accept it. Your keystore becomes the *upload key*, and Google holds the key that signs what users install. If you ever lose your keystore, Google can reset the upload key, which is much better than being stuck.

## 2. Create the app

Play Console → Create app:
- App name: `SpendSense: Expense Tracker`
- Default language: English (India) – en-IN
- App or game: App
- Free or paid: Free
- Accept the declarations

## 3. App content (Policy and programs → App content)

| Section | Answer |
|---|---|
| Privacy policy | `https://github.com/akshayjadhav237237-cmd/new-spendsense/blob/main/PRIVACY.md` |
| App access | All functionality is available without special access (no login) |
| Ads | No, my app does not contain ads |
| Content rating | Fill in the questionnaire: category *All other app types*, answer **No** to everything (no violence, no user-generated content shared with others, no location sharing, no gambling, no purchases). Expected rating: Everyone / 3+ |
| Target audience | 18 and over. It's a money app, and picking only adult ages avoids the Families policy. |
| News app | No |
| Data safety | See [data-safety.md](data-safety.md). Answer: no data collected or shared |
| Government app | No |
| Financial features | SpendSense doesn't provide loans, banking, payments or credit reports. It records money you lent to friends, but it doesn't lend money. Pick the option that matches personal budgeting or expense tracking, or "my app doesn't provide any of these financial features" if nothing fits. Do **not** pick personal loans. |
| Health apps | Not a health app |
| Advertising ID | No (the app doesn't use it) |
| Sensitive permissions (SMS) | See [sms-permission-declaration.md](sms-permission-declaration.md) |

## 4. Store listing

Copy from [listing.md](listing.md), then upload:
- `icon-512.png` as the app icon
- `feature-graphic.png` as the feature graphic
- everything in `screenshots/` as phone screenshots, in order

## 5. Closed test → production

1. Testing → Closed testing → Create track. Upload the `.aab` and add your testers' Gmail addresses (or a Google Group).
2. Send testers the opt-in link. They need to install from Play and stay opted in for 14 days.
3. Fix anything they report and upload new builds to the same track. That's fine during the 14 days.
4. Dashboard → Apply for production. Google asks a few questions about the test (how you found testers, what you changed). Answer honestly and specifically.
5. After approval, create a production release with the same `.aab` and roll it out.

## Things that were changed for Play policy

These went into version 2.6.0, so you don't need to do them yourself:

- Targets Android 16 (API 36). Play requires this for new apps.
- `SEND_SMS`, `READ_CONTACTS` and `READ_PHONE_STATE` removed. Reminders open the user's SMS or WhatsApp app with the text ready.
- An explanation screen appears before the SMS permission prompt.
- CI fails the build if any 64-bit native library isn't 16 KB page aligned (a Play requirement).
- New original icon (the default Capacitor icon was still in use).
- Demo receipts are hidden in release builds.
- Plain-language text across the app.

## Not tested yet

Nobody has run 2.6.0 on a real phone. Before uploading, install the test APK from the GitHub release and check SMS import, receipt scan, voice entry and reminders on your own phone.
