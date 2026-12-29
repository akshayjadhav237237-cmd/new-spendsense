# Checks that need a real phone

Release: 2.14.0 (version code 35). **None of these have been done yet.** Automated tests cover the logic in a browser and on the JVM. They can't prove that Android, the phone's own apps or the release build behave.

Write the date, phone, Android version and result next to each heading. Fix every failure marked **Must pass** before you send the app for review.

Use two builds:

| Build | App ID | Used for |
|---|---|---|
| Signed release, installed from Play Internal testing | `com.sovane.app` | Everything, unless a step says otherwise |
| Test APK from GitHub | `com.sovane.app.dev` | Steps that use `run-as` to reach private files. Release builds block that. |

Use made-up data. Set the shell variable for the build you are testing first. The commands are for macOS, Linux or Git Bash.

```bash
APP=com.sovane.app
```

## 1. Release build smoke test — Must pass

R8 removes and renames code only in the release build, so a working test APK proves nothing here.

1. Install from Play Internal testing. Open the app and finish the welcome screen.
2. Add an expense and a loan. Run `adb shell am force-stop $APP`, reopen, and check that both are still there.
3. Use each native feature once: Bank SMS, receipt scan, voice, contact picker, save to Downloads, share a statement, Block screenshots, the widget, quick add from the notification, a local notification, and a backup.
4. Run `adb logcat -d | grep -E "FATAL|ClassNotFound|NoSuchMethod|UnsatisfiedLink"`.

Expected: every feature works, and the log has nothing from Sovane.

## 2. Bank SMS — Must pass

1. Fresh install. Settings → Bank SMS: Auto-add is off.
2. Start SMS access. Sovane's explanation comes first and mentions messages checked when the app is closed. Press Back, then try **Not now**. The Android prompt must not appear either time.
3. Start again, Continue, Allow. Recent bank alerts are listed. Compare 10 with the real messages.
4. **App closed:** swipe Sovane away from Recents. Make a small UPI payment. When the bank SMS arrives, open Sovane. The payment is listed once.
5. **After a restart:** restart, unlock, do not open Sovane, and make another payment. Open Sovane. It is listed once.
6. **Late open:** leave the app closed overnight with several bank messages arriving. None are missed or doubled.
7. Send a text from a second phone: `Bhai I paid Rs 500 to Ramesh`. It must not appear.
8. Receive an OTP and an offer. Neither appears.
9. Turn on Auto-add. Older messages stay for review. A new payment to a well-known shop, such as Swiggy, is added by itself.
   - Send 1 rupee to a friend. It waits in Expenses → SMS and is **not** added as an expense. Tap **I lent this**, save, and check it is in Lend and not in Expenses. Tap **Undo**: it is in neither.
   - When the notice "Added from SMS" shows, open Settings quickly and tap **View**. Settings closes and the new entry is outlined.
10. Remove SMS permission in Android Settings. Reopen the app: no crash, and **Paste a bank message** works with the samples in [reviewer-instructions.md](play-store/app-access/reviewer-instructions.md).
11. Two SIMs, and one long alert that arrives in several parts, if you can.

`adb shell am force-stop` is not the same as closing the app. Android blocks broadcasts to a force-stopped app until it is opened again. The app should then find the missed messages when it scans.

**Message text is not stored (test APK):**

```bash
adb exec-out run-as com.sovane.app.dev cat databases/spendsense_v2SQLite.db > check.db
adb exec-out run-as com.sovane.app.dev cat databases/spendsense_v2SQLite.db-wal > check.db-wal
sqlite3 check.db "SELECT count(*) FROM sms_inbox WHERE raw_body IS NOT NULL AND length(raw_body) > 16;"
```

Expected: 0. Also search the files for an unusual word from one of the messages, with `strings check.db check.db-wal | grep -i "word"`. Shop names are kept, so pick a word that isn't one. Delete the copies afterwards.

## 3. Camera and receipt reading

1. Photograph three real receipts: a printed bill, a faded one and a long one. The photo is upright, and the total and shop are right or easy to correct.
2. Turn on flight mode and repeat. It still works, because the reader is inside the app.
3. Cancel the camera, and refuse the camera permission. No crash. Choosing from the gallery works.
4. Save, force-stop and reopen. The photo opens.
5. Delete the expense. Check that no original is left behind: `adb shell ls -R /sdcard/Android/data/$APP/files/Pictures`.

## 4. Damaged database — Must pass

Test APK only. **This destroys the app's data.**

1. Add 3 expenses, a loan and a receipt. Make a backup. Then add 1 more expense, so you can tell the backup from the live data.
2. Close the app and damage the file:
   ```bash
   adb shell am force-stop com.sovane.app.dev
   adb shell run-as com.sovane.app.dev ls -la databases
   adb shell "run-as com.sovane.app.dev rm -f databases/spendsense_v2SQLite.db-wal databases/spendsense_v2SQLite.db-shm"
   adb shell "run-as com.sovane.app.dev dd if=/dev/urandom of=databases/spendsense_v2SQLite.db bs=4096 seek=2 count=8 conv=notrunc"
   ```
3. Open the app. It must say that data couldn't be read. An empty app with no message is a failure.
4. Export first if the screen offers it (section 5). Then tap **Restore last backup**. The 3 expenses, loan and receipt return, the totals match, and success is not reported if nothing was restored.
5. Force-stop and reopen. The warning does not return.
6. Repeat, but damage the header: use `seek=0 count=1` in the last command. SQLite may handle this case differently.
7. Repeat with no backup on the phone. The app must say so clearly, and must not claim it restored anything.

## 5. Emergency export

1. In the damaged state from section 4, use the export offered on the recovery screen, if this build has one.
2. The file opens on a computer. It says, or makes clear, if some records could not be read.
3. Restore it into a clean install and compare the counts.
4. Cancel the share sheet halfway. The app returns to the recovery screen.

## 6. Erase all data — Must pass

1. Set a name, turn on Auto-add, add a custom category, a receipt and a manual backup, export a statement, add the widget and turn on the quick-add notification.
2. Settings → Advanced → Erase all data. The app returns to its first-run state. Name, category and backups are gone, and Auto-add is off.
3. The widget shows no old totals. Old notifications do not fire.
4. Reopen the app after a new bank SMS. Older transactions do not come back.
5. Test APK: `adb shell run-as com.sovane.app.dev find files cache -type f` lists no receipts, backups, statements, exports or logs from before.
6. Files in Documents and Downloads are still there. The app says so.

## 7. Backup and restore — Must pass

1. Write down the totals on Home, Lend and Summary, wallet balances, budgets, goals, categories and splits. Save a backup to Documents.
2. Uninstall, reinstall, and restore from the file. Every number matches and receipts open.
3. Restore the same file again. Nothing is doubled.
4. Move data from the old test app: export there, restore in Sovane, compare.
5. Choose a wrong file, such as a photo. There is a clear message and nothing changes.
6. **No cloud copy:** `adb shell bmgr backupnow $APP` reports that backup is not allowed. Uninstall and reinstall from Play: the app starts empty.

## 8. 16 KB memory pages — Must pass

1. Make an emulator with a 16 KB system image, or use a Pixel 8 or later with **Boot with 16KB page size** in Developer options ([guide](https://developer.android.com/guide/practices/page-sizes#test)).
2. `adb shell getconf PAGE_SIZE` prints `16384`.
3. Open the app, add an expense, scan a receipt, force-stop and reopen. These steps load both native libraries.
4. There is no "page size compat mode" warning, and `adb logcat -d | grep -E "dlopen|SIGSEGV"` shows nothing from Sovane.

## 9. Private data in the system log — Must pass

```bash
adb logcat -c
# Now receive a bank SMS, scan a receipt, use voice, add a loan with a name and number, share a statement.
PID=$(adb shell pidof $APP)
adb logcat -d --pid=$PID > log.txt
grep -niE "debited|credited|otp|a/c|upi|[6-9][0-9]{9}|<name you used>|<amount you used>" log.txt
```

Expected: no message text, names, phone numbers or amounts. Then read the file from Settings → Advanced → Export error log and check the same. Delete both files.

## 10. TalkBack

1. Turn on TalkBack. Go through Home, Add expense, Bank SMS, Lend, Reminder and Erase all data with swipes only.
2. Every button has a name. The order makes sense. An open sheet keeps focus inside, and closing it returns to where you were.
3. Selected tabs, switches and errors are read out.
4. With **Hide amounts** on, TalkBack does not read hidden amounts.
5. Repeat the main screens with the largest font and display size. Nothing important is cut off.

## 11. Vibration

1. Save, delete, switch and approve: short and even, never doubled.
2. Turn haptics off in the app if the switch exists, and separately in Android. Both are respected.

## 12. Widget

1. Add it. The total matches Home. Resize it and check light and dark.
2. Add an expense in the app, by voice, from the notification and from an approved SMS. The widget updates each time.
3. Turn on **Hide amounts**. The widget hides them too, straight away and after a restart. Turn it off again.
4. Check it after midnight, on the 1st of the month and after a restart.
5. Each button opens the right place, both when the app is closed and when it is open.

## 13. Voice

1. First use: Sovane explains the speech service before the Android microphone prompt. Refuse once. Typing still works.
2. Online: "200 chai", "auto 80 kal", and one line of Hindi.
3. Flight mode with the offline language pack installed, then without it. You get a clear message or a result, never an endless wait.
4. Switch apps, take a call and lock the phone while listening. The microphone stops. Android's microphone dot goes away.
5. A phone with no Google app, if you can find one.

## 14. Notifications after a restart

1. Allow notifications. Set a loan reminder and a subscription for tomorrow.
2. Restart and unlock without opening Sovane. The notification arrives once. Between 21:00 and 09:00 it waits until morning.
3. Tapping it opens the right place. Quick add from the notification saves one expense, not two.
4. Update the app over an older build. Reminders still arrive.
5. Leave the phone idle overnight on battery saver. Try a phone that closes background apps aggressively, such as Xiaomi, Realme, Oppo or Vivo.

## 15. Back button

1. Open a sheet, then a confirmation over it. Back closes one layer at a time.
2. From another tab Back goes to Home, and from Home it leaves the app.
3. With the keyboard open, Back closes only the keyboard.
4. Try gesture Back from both edges and 3-button navigation. On Android 13 and later, turn on predictive back in Developer options.
5. Opened from the widget or a notification, Back still behaves this way.

## 16. Screen, sharing and updates

1. Status bar, camera cutout and navigation bar never cover content, in light and dark.
2. Reminder: WhatsApp and SMS open with the right person and message. Nothing is sent until you press send.
3. Statement as PDF and as an image: both open in another app and match the Lend screen.
4. Block screenshots: a screenshot is refused, and Recents shows a blank card.
5. Split a bill, force-stop, edit it, and undo it. Friends' balances are right each time.
6. Install version code 35, add data, then update to the next build. Nothing is lost.
7. Old phone: Android 6 to 9 if you can. Save a backup and a statement, which use storage permission there.

## 17. No network

1. `adb shell dumpsys package $APP | grep "permission.INTERNET"` prints nothing. (`ACCESS_NETWORK_STATE` may be listed: libraries use it, and it gives no internet access.)
2. Scan several receipts and leave the app open for 10 minutes online, then in the background for an hour. Check `adb logcat -d | grep -iE "SecurityException|datatransport|FATAL"`. The receipt reader contains a Google library that tries to schedule uploads. It has no permission to, and it must fail quietly instead of crashing the app. Try this on Android 13 or older as well as 14 or newer, because job rules changed in 14 ([JobInfo.Builder](https://developer.android.com/reference/android/app/job/JobInfo.Builder)).
