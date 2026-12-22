# Known limits

For Sovane 2.14.0 (version code 35), December 2026.

## Not tested on a phone

Everything in [DEVICE_VERIFY_LATER.md](DEVICE_VERIFY_LATER.md) is still to do. The most important items are the release build itself, bank SMS while the app is closed, recovery from a damaged database, and 16 KB devices. Importing a real backup from the original web version is also untested, because no real file was available. Test files stand in for it.

## Bank SMS

- Banks change their wording. Some alerts are missed, or need the shop or amount corrected.
- Android blocks new-message checks for an app that was force-stopped, and some phones stop closed apps to save battery. Missed messages are looked for the next time the app opens and scans.
- Messages from ordinary phone numbers are always ignored, even if a bank used one. Paste those in.

## Voice

- Uses the phone's speech service, which may need internet or an offline language pack. If neither is there, type instead.

## Reminders

- Reminders due between 21:00 and 09:00 wait until 09:00.
- Phones that limit background work can deliver them late.

## Data

- Backup files and the database are not encrypted. There is no app lock.
- Android cloud backup is off, so uninstalling without a saved backup file loses everything.
- Sovane and the old SpendSense app don't share data. See [INSTALL.md](../INSTALL.md#moving-from-the-old-app).
- Old backups with XP, level or reward data import without those fields. All money data is kept.
- When a bill doesn't split evenly, the leftover paise go to your own share, so the shares always add up to the total.

## Browser preview (developers)

The browser version uses `sql.js` and saves to IndexedDB a moment after each change. Closing the tab at once can lose the last change. The Android app writes straight to SQLite.

## Language

The app's screens are in English. Voice entry understands English, Hindi and Hinglish.

## Permissions

- Asked for only when needed: SMS, camera, microphone, notifications, and storage on older Android versions.
- Absent: `INTERNET`, `ACCESS_NETWORK_STATE`, `SEND_SMS`, `READ_CONTACTS`, `READ_PHONE_STATE`, `FOREGROUND_SERVICE`, `SCHEDULE_EXACT_ALARM`, biometrics. CI checks the release build for these.
