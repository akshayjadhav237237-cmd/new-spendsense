# Security

## How Sovane protects data

- **No internet permission.** `android.permission.INTERNET` is removed from the manifest. CI builds a release bundle and checks its final permission list, so a library can't bring it back unnoticed.
- **SMS.** Messages are read on the phone. The app keeps the amount, merchant, date, direction, sender name, last digits and reference number. It does not store the message text. Personal phone numbers, OTPs and offers are ignored. Only Android can deliver messages to the app's SMS receiver.
- **Receipts.** Text is read on the phone by the copy of Google ML Kit inside the app.
- **Voice.** The phone's own speech service does the listening. It is often Google's and may send audio to its servers. Sovane gets only the text and saves no audio.
- **Storage.** Records are in the app's private storage. The database and backup files are **not encrypted by the app**. Anyone who can unlock the phone can open Sovane, and anyone who gets a backup file can read it.
- **Cloud backup.** `allowBackup` is off, and the backup rules exclude the app's data from cloud backup and phone-to-phone transfer.
- **Screen.** Block screenshots and Hide amounts are in Settings → Privacy.
- **Error log.** The log leaves out amounts, phone numbers, account digits and SMS text by pattern. Patterns can miss something, so read the file before you send it. It leaves the phone only if you share it.
- **Erase.** Settings → Advanced → Erase all data clears the app's own storage. Files saved to Documents or Downloads stay.

There is no app lock. Sovane does not protect against a rooted or unlocked phone, or malware with system access.

## Supported versions

Only the newest release gets fixes. The old SpendSense app (`com.spendsense.app`) gets none. Move to Sovane with a backup file as described in [INSTALL.md](INSTALL.md#moving-from-the-old-app).

## Report a problem

1. On GitHub, open the **Security** tab and choose **Report a vulnerability**. That keeps the report private.
2. If the button isn't there, open an [issue](https://github.com/akshayjadhav237237-cmd/new-spendsense/issues) that says only that you have a security report and need a private way to send it. Leave out the details, because issues are public.

Include the app version, Android version, phone model, steps, and what someone could do with the problem. Use made-up data. Never send real bank messages or a real backup.

Sovane is a small project. There is no bug bounty and no promised response time, but reports about personal data are looked at first.
