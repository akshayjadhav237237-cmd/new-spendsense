# SMS permission declaration

SpendSense uses `READ_SMS` and `RECEIVE_SMS`. Play treats these as high-risk permissions, so the first upload will ask you to fill in the **Permissions Declaration Form** (Play Console → App content → Sensitive app permissions → SMS and Call Log). Review usually takes a few days, and this is the part most likely to be rejected, so answer it carefully.

`SEND_SMS`, `READ_CONTACTS` and `READ_PHONE_STATE` are no longer in the app. Reminders open the user's own SMS app with the text filled in, and contacts come from Android's picker. Don't declare those three.

## Form answers

**Core functionality**
SMS-based money management

**Which permissions?**
`READ_SMS`, `RECEIVE_SMS`

**Describe how your app uses these permissions** (paste and adjust):

```
SpendSense is a personal expense tracker. Its main feature is building the user's spending history automatically from the payment alerts their bank and UPI apps send by SMS.

RECEIVE_SMS: when a new SMS arrives from a bank or payment sender, SpendSense reads it on the device, pulls out the amount, merchant, date and last 4 digits of the account, and shows it in an inbox where the user approves it as an expense. If the user has turned on auto-add, it is added directly and can be undone. Incoming payments are matched against money the user lent to friends, so they can mark a loan as repaid.

READ_SMS: when the user first turns on SMS import, SpendSense reads recent bank and UPI messages already on the phone so their spending history isn't empty, and re-checks for new alerts each time the app opens.

Messages from personal contacts, OTPs and promotional texts are ignored. The full message text is not stored. The app has no INTERNET permission, so no SMS data can leave the device. Before Android's permission prompt, the app shows its own screen explaining what is read and why. The feature is optional; users who decline can add expenses by hand, by voice or by scanning a receipt.
```

**Demo video**
Upload a short screen recording (YouTube unlisted or a Google Drive link set to "anyone with the link"). See the script below.

## Demo video script (about 60 seconds)

Record on a real phone that has a few bank or UPI SMS alerts. Use the release build if possible.

1. Open SpendSense fresh (clear data first). Show the home screen. (5 s)
2. Go to Settings → SMS inbox, or tap the SMS prompt on Expenses. (5 s)
3. Pause on SpendSense's own explanation screen so the text is readable: what's read, that it stays on the phone, and the Continue and Not now buttons. (8 s)
4. Tap Continue, then Allow on Android's prompt. (5 s)
5. Show the inbox filling with parsed alerts: amount, merchant and bank. Approve one. (10 s)
6. Open Expenses and show the approved expense in the list. (5 s)
7. Send yourself a test bank-style SMS from another phone, or wait for a real one. Show it appear in the inbox. (10 s)
8. Show a repayment match on the Lend tab ("Looks like a repayment"), if you have one. (5 s)
9. Show Settings → Erase all data, to make the point that data is local. Don't tap it. (5 s)

No voice-over is needed. Captions are optional.

## If the declaration is rejected

Google sometimes rejects SMS access even for money-management apps. If that happens, you can still publish:

1. In `android/app/src/main/AndroidManifest.xml`, change the two lines to:
   ```xml
   <uses-permission android:name="android.permission.READ_SMS" tools:node="remove" />
   <uses-permission android:name="android.permission.RECEIVE_SMS" tools:node="remove" />
   ```
2. Bump the version, build a new signed bundle and upload it. Then remove the declaration in Console.

Without the permissions, the app still works. The SMS inbox stays empty and users add expenses by hand, by voice or by receipt. You can appeal later with a better video.
