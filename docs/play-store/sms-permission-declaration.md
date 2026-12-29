# SMS permission declaration

Sovane asks for `READ_SMS` and `RECEIVE_SMS`. Google limits both. You must fill in the Permissions Declaration Form when you upload the first bundle: Play Console → App content → Sensitive app permissions → SMS and Call Log. This is the part of the submission most likely to be rejected, so finish everything else first.

## The rule we rely on

Google lists **"SMS-based money management"**, with apps that track and manage budgets as its example, among the uses that may get an exception. It covers `READ_SMS` and `RECEIVE_SMS`. Source: [Use of SMS or Call Log permission groups](https://support.google.com/googleplay/android-developer/answer/10208820), seen in search results on 22 December 2026. The page itself could not be opened from the build machine. **Open it and read it yourself before you submit.**

The exception is a decision Google makes, not a right. The page asks that:

- the SMS feature is core to the app and prominent in the store description
- there is no other way to do the same job
- budgeting apps do not send out non-financial or personal SMS history
- the form is accurate

The change Google announced for 27 January 2027 is about `READ_CALL_LOG`. It does not affect Sovane.

`SEND_SMS`, `READ_CONTACTS` and `READ_PHONE_STATE` are not in the app. Do not declare them.

## Form answers

**Is your app the default SMS, Phone or Assistant handler?** No

**Permissions used:** `READ_SMS`, `RECEIVE_SMS`

**Core functionality:** SMS-based money management. Do not tick any other use.

**Describe how the app uses these permissions**

```
Sovane is a personal expense tracker. Its core feature is building the user's spending record from the payment alerts that banks and UPI apps send by SMS.

RECEIVE_SMS: when an SMS arrives, including while the app is closed, Sovane checks it on the phone. If it is a bank or UPI payment alert, the app takes out the amount, merchant, date, last digits of the account and reference number, and lists it for the user to save as an expense, a loan or a repayment.

READ_SMS: when the user turns the feature on, or taps Rescan, Sovane checks messages received in the last 30 days, so the record does not start empty and alerts missed by the phone are found.

Messages from personal phone numbers, OTPs and promotional messages are ignored. The message text is not stored. The app does not have the INTERNET permission and does not send SMS data anywhere. Automatic adding is off by default. When it is on, it adds payments to shops and repayments from people the user has lent to. Other payments wait for the user.

Before the Android permission prompt, the app shows its own screen saying what is read, that new messages are checked even when the app is closed, and that nothing is uploaded. The user must tap Continue. The rest of the app works without the permission.
```

**Why is there no alternative?**

```
Indian banks and UPI apps report each payment by SMS from many different senders. There is no single on-device source that covers all of a person's accounts. The SMS User Consent and SMS Retriever APIs are made for one-time codes: they return one message at a time while the user is present, so they cannot build a spending record or catch an alert that arrives while the app is closed. Bank account aggregation would need a server, internet access and bank consent, which this app does not have. Users who refuse can paste one message at a time or type an expense, but that is manual work and does not replace the automatic record.
```

**Demo video:** an unlisted YouTube link, or a Drive link that anyone can open.

## Before you submit, check in the final build

- [ ] The screen before the Android prompt says that SMS are read, why, that new messages are checked **even when the app is closed**, and that nothing is uploaded
- [ ] Going back or tapping Not now does not open the Android prompt
- [ ] Auto-add is off on a fresh install
- [ ] A message from a normal phone number is ignored
- [ ] The store short description and the first section of the full description are about SMS
- [ ] The privacy policy is live and opens from Settings → Privacy policy

Google's rules for the disclosure screen are in [the User Data policy](https://support.google.com/googleplay/android-developer/answer/10144311) and [its best practices](https://support.google.com/googleplay/android-developer/answer/11150561): it must be inside the app, come before the prompt, and need a clear tap to accept.

## Demo video script (about 90 seconds)

Use a real phone and the release build. Clear the app's data first. Hide other notifications, and don't show real balances or names. A second phone cannot send the test alert, because Sovane ignores personal numbers: wait for a real bank SMS, for example by paying someone 1 rupee by UPI.

| Time | Show | Caption |
|---|---|---|
| 0:00 | Open Sovane, finish the welcome screen, show Home | Sovane, an expense tracker |
| 0:08 | Settings → Bank SMS | SMS tracking is optional |
| 0:14 | Tap the button that turns on SMS. Hold on Sovane's own explanation for 6 seconds so it can be read | Shown before the Android prompt |
| 0:24 | Tap Continue, then **Allow** on the Android prompt | The user agrees |
| 0:30 | The list fills with payment alerts. Point out amount, merchant and account digits | Read on the phone |
| 0:38 | Tap **Expense** on one. Open Expenses and show it there | It becomes an expense |
| 0:46 | Close the app from Recents. Make a small UPI payment and show the bank SMS arriving. Open Sovane: the payment is listed | Checked while the app is closed |
| 1:02 | Android Settings → Apps → Sovane → Permissions → SMS → Don't allow | Now without permission |
| 1:10 | Back in Bank SMS, start again, and tap **Not now**. The app carries on | Refusing is fine |
| 1:16 | Use **Paste a bank message** with a sample from [the reviewer notes](app-access/reviewer-instructions.md). Tap **Expense** | Works without permission |
| 1:26 | Settings → Privacy policy | Policy inside the app |

If the closed-app step is slow, cut the wait but keep both sides of it. Do not stage a result the app did not produce.

## If the request is rejected

1. Read the reason. If it is the video, the listing or the disclosure, fix that and send it again.
2. If Google refuses the use itself, you can publish without SMS. In `android/app/src/main/AndroidManifest.xml` change both lines to:
   ```xml
   <uses-permission android:name="android.permission.READ_SMS" tools:node="remove" />
   <uses-permission android:name="android.permission.RECEIVE_SMS" tools:node="remove" />
   ```
3. Raise the version code, build a new bundle, remove the declaration, and deactivate any older bundle on every track that still has the permissions.
4. Rewrite the listing and policy. The paste box still works, but the automatic part must go from the text.
