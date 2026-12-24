# SMS permission declaration

Choose **SMS-based money management** under the [Play SMS exception](https://support.google.com/googleplay/android-developer/answer/10208820). Request only READ_SMS and RECEIVE_SMS. Google must approve this use. Do not claim to be the default SMS handler or to initiate payments.

## Core functionality statement

SpendSense builds a private spending history from bank and UPI alerts. READ_SMS lets users import recent transactions and recover alerts missed while the app was inactive. RECEIVE_SMS identifies new payments in the background, including when the app is closed. The app filters messages locally, excludes verification codes and promotional messages, and stores transaction metadata and duplicate identifiers. Users review suggested expenses and repayments or choose automatic recording for new matches. Pasting a single alert cannot provide unattended tracking or history recovery. Messages are not sent to a developer server. Users can export records they choose. Reminders open an external messaging app and require the user to send.

## Reviewer video

Record a release build on a dedicated phone using synthetic transactions. Keep account details, notifications and private names off camera. Provide an accessible unlisted link and test it signed out.

1. Start with permissions unset. Show Settings → Bank SMS → Check again. Pause on the disclosure, including the background explanation, local processing, Continue and Not now. Follow the [user data policy](https://support.google.com/googleplay/android-developer/answer/10144311).
2. Tap Continue, then Allow in Android. Show an existing alert parsed in the inbox. Tap Approve. Show the matching amount once under Expenses.
3. With Auto-add off, leave the app, receive a supported test alert, return and show its parsed amount, merchant and direction for review. Enable Auto-add and demonstrate one new debit appearing once after resume. Use distinct references.
4. In a second fresh test profile, repeat the prompt and tap Deny. Show manual expense entry. Open Bank SMS → Paste bank SMS, paste the example below and tap Review. Show Approve and confirm a single new expense without another permission prompt.
5. Show Android app permissions to demonstrate revocation. Verify that the developer did not pregrant SMS permissions.

```text
Rs 450 debited from HDFC Bank A/c XX1234 to SWIGGY via UPI ref 123456789012.
```

If rejected, address the reason before resubmission. A permission-free variant must also remove receiver and runtime-request paths, retain paste and manual entry, revise all disclosures and repeat QA.
