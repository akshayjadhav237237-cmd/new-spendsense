# Publishing Sovane on Google Play

App name: Sovane. Package: `com.sovane.app`. Release: 2.14.0 (version code 35). Do these steps in order.

Pages on `support.google.com` could not be opened from the build machine. Facts from them come from search results on 22 December 2026. Pages on `developer.android.com` were read directly. Follow the links and check before you submit.

## 1. Before you open Console

- [ ] Do the short trademark search in [name-check.md](name-check.md). The package ID can never be changed after the first upload.
- [ ] Create an email address for the app. Console needs a developer email and shows it to the public. Don't add it to this repository.
- [ ] Complete identity and phone verification in Console. Google is also [verifying developers for installs outside Play](https://developer.android.com/developer-verification), so check that `com.sovane.app` is registered to you.
- [ ] Put the privacy policy online with the three steps in [privacy-site/DEPLOY.md](privacy-site/DEPLOY.md). Open the address in a private window to check it.
- [ ] Work through [DEVICE_VERIFY_LATER.md](../DEVICE_VERIFY_LATER.md) on a real phone.
- [ ] Make new screenshots and a new feature graphic from the final build ([listing.md](listing.md#graphics)).

## 2. Build the signed bundle on your computer

`android/keystore.properties` and the `.jks` file stay on your computer. See [KEYSTORE_WARNING.md](../KEYSTORE_WARNING.md).

```bash
git pull
npm ci
npm run build
npx cap sync android
cd android
./gradlew bundleRelease
```

On Windows use `gradlew.bat bundleRelease`. The file is `android/app/build/outputs/bundle/release/app-release.aab`.

Never upload a GitHub test APK or anything built by CI. Those are signed with throwaway keys.

Every upload needs a higher version code. `npx tsx scripts/bump-version.ts patch` raises it.

## 3. Create the app

Play Console → Create app:

- Name: `Sovane: Expenses & Splits`
- Default language: English (India)
- App, not game. Free. Google does not let a free app become a paid download later, but in-app purchases can still be added.
- Accept **Play App Signing**. Your key becomes the upload key, and Google can reset that if you lose it.

## 4. App content

Monitor and improve → Policy and programs → App content. Finish every row. Closed testing needs them too.

| Section | What to enter |
|---|---|
| Privacy policy | Address of your deployed [privacy site](privacy-site/) |
| Sign-in details | [app-access/reviewer-instructions.md](app-access/reviewer-instructions.md) |
| Ads, news, government, health, advertising ID | [content-rating.md](content-rating.md#other-app-content-answers) |
| Content rating | [content-rating.md](content-rating.md) |
| Target audience | [18 and over](content-rating.md#target-audience) |
| Data safety | [data-safety.md](data-safety.md) |
| Financial features | [financial-features.md](financial-features.md) |

## 5. Store listing

Copy the English, Hindi and Marathi text from [listing.md](listing.md). Upload the icon, feature graphic and screenshots.

## 6. Upload and declare SMS

Upload the bundle to Internal testing or Closed testing. Console then asks for the SMS declaration. Use [sms-permission-declaration.md](sms-permission-declaration.md) and its video script.

Look at **App bundle explorer** after the upload:

- Permissions match the list below
- 16 KB page support shows no warning
- DEX size. From 15 February 2027 Google sets optimisation minimums for apps with more than 10 MB of DEX ([policy timeline](https://developer.android.com/distribute/play-policies)). CI prints the size.

## 7. Closed test, then production

Follow [closed-testing.md](closed-testing.md): 12 testers for 14 days on newer personal accounts. Use [tester-feedback.md](tester-feedback.md) for the invitation and the questions.

## What the bundle should contain

| Item | Expected |
|---|---|
| Target Android version | API 36. Required for new apps since 31 August 2026 ([source](https://developer.android.com/google/play/requirements/target-sdk)). |
| 16 KB memory pages | All 64-bit libraries aligned. Updates that aren't are blocked from 1 February 2027 ([source](https://developer.android.com/guide/practices/page-sizes)). |
| Permissions users see | SMS, microphone, camera, notifications. Storage on older Android versions only. |
| Must be absent | `INTERNET`, `ACCESS_NETWORK_STATE`, `SEND_SMS`, `READ_CONTACTS`, `READ_PHONE_STATE`, `AD_ID` |

The "Release check" job in CI builds a release bundle with a throwaway key and checks all of this. It proves the release build compiles and is packaged correctly. It does not prove that it runs, so step 1 still needs a phone.

## All files

| File | For |
|---|---|
| [listing.md](listing.md) | Name, descriptions in three languages, contact, graphics |
| [privacy-site/](privacy-site/) | Privacy policy web page |
| [data-safety.md](data-safety.md) | Data safety form |
| [sms-permission-declaration.md](sms-permission-declaration.md) | SMS form and video script |
| [financial-features.md](financial-features.md) | Financial features form |
| [content-rating.md](content-rating.md) | IARC, audience and small declarations |
| [app-access/reviewer-instructions.md](app-access/reviewer-instructions.md) | Notes and sample messages for Google's reviewer |
| [closed-testing.md](closed-testing.md) | Test track and production access |
| [tester-feedback.md](tester-feedback.md) | Message and questions for testers |
| [name-check.md](name-check.md) | Name search results |
