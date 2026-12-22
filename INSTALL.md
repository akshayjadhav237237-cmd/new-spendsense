# Installing Sovane

## Where to get it

Sovane is being prepared for Google Play. Once it is there, Play is the simplest and safest way to install it. Until then you can install an APK from the [GitHub Releases page](https://github.com/akshayjadhav237237-cmd/new-spendsense/releases).

You need Android 6.0 or later. Leave about 150 MB free for the app and your receipts.

| Build | App ID | Notes |
|---|---|---|
| Google Play or signed release | `com.sovane.app` | The normal app |
| GitHub release marked "test" | `com.sovane.app.dev` | Installs beside the normal app with its own data. Each test build may be signed with a different key, so a newer one can refuse to install over an older one. Export a backup, uninstall, then install the new one. |
| Old SpendSense app | `com.spendsense.app` or `com.spendsense.app.dev` | A different app. It is not updated any more. |

Data is never shared between these. Android treats them as separate apps.

## Moving from the old app

Installing Sovane does not update or change the old SpendSense app.

1. In the old app, open Settings → Advanced → Backups and export a **JSON** file. A CSV can't be restored.
2. Save it somewhere you can find it, such as Downloads.
3. In Sovane, open Settings → Advanced → Backups → Restore from a file, and choose it.
4. Compare the totals on Home and Lend. Open a receipt.
5. Give Sovane the permissions you want. They don't carry over.
6. Only then turn off SMS access in the old app, or uninstall it. Uninstalling deletes everything in it.

The backup file is not encrypted. Delete copies you no longer need.

For the much older web version, see [docs/MIGRATING_FROM_V1.md](docs/MIGRATING_FROM_V1.md).

## Install an APK

1. On your phone, open the [Releases page](https://github.com/akshayjadhav237237-cmd/new-spendsense/releases) and download the APK. The one with `universal` in its name works on every supported phone.
2. Check the file. On a computer, compare its SHA-256 with `SHA256SUMS.txt` from the same release:
   ```powershell
   Get-FileHash .\sovane-test-universal.apk -Algorithm SHA256
   ```
   On macOS or Linux use `shasum -a 256 <file>`.
3. Tap the file. If Android says the browser or file manager can't install apps, open the setting it offers, allow it, and go back.
4. Tap **Install**. Play Protect may warn about an app it doesn't know. Only continue if the file came from the page above and the SHA-256 matched.
5. Turn the "install unknown apps" permission off again.

On some phones, Android blocks SMS access for apps installed from a file. If SMS is greyed out, open Android Settings → Apps → Sovane, tap the three dots and choose **Allow restricted settings**. You can also skip SMS and paste bank messages.

### With a computer

```bash
adb devices
adb install -r path/to/sovane.apk
adb shell am start -n com.sovane.app/com.spendsense.app.MainActivity
```

For a test build use `com.sovane.app.dev/com.spendsense.app.MainActivity`. The second half still has the old name because it is the code's package name, which users never see. `-r` keeps your data when the app ID and signing key are the same.

## Permissions

All of these are optional. Android asks when you first use the feature.

| Permission | Used for | If you say no |
|---|---|---|
| SMS | Finding bank and UPI payment alerts, including new ones that arrive while the app is closed. Sovane shows its own explanation first. The message text is never stored. | Paste a bank message in Settings → Bank SMS, or add expenses by hand |
| Microphone | Voice entry. Your phone's speech service, often Google's, does the listening and may go online. | Type the same words |
| Camera | Photographing receipts. Text is read on the phone. | Choose a photo, or type |
| Notifications | Reminders, budget alerts and quick add | Alerts show inside the app |
| Storage, on older Android versions | Saving and opening files | Use the share sheet |

Reminders need no permission. Sovane opens WhatsApp or your SMS app with the message ready, and you press send.

To change your mind, open Android Settings → Apps → Sovane → Permissions.

## Common problems

**"App not installed".** Usually an app with the same ID but a different signing key is already there, which is common with test builds. Export a backup from it first, then uninstall it and try again. It can also mean the APK is for another processor type (use the universal one) or that storage is full.

**Will an update erase my data?** Not if the app ID and signing key match. Make a backup first anyway.

**I uninstalled the app. Can I get my data back?** Only from a backup file you saved outside the app. Sovane is not part of Android's cloud backup.

**Bank messages don't appear.** Check that SMS access is allowed, then tap Rescan in Settings → Bank SMS. Some phones stop closed apps from running: allow Sovane to run in the background in battery settings. Banks word messages differently, so some aren't recognised. Paste one to see.

**How do I check that it has no internet permission?** Run `adb shell dumpsys package com.sovane.app | grep android.permission.INTERNET`. It should print nothing.
