# Sign-in details and reviewer notes

Play Console → App content → Sign-in details (older name: App access). Google explains what it needs in [answer/15748846](https://support.google.com/googleplay/android-developer/answer/15748846).

**Answer:** all functionality is available without special access. There is no login. If there is a box for other instructions, paste the notes below. Bank SMS does not arrive on a test phone, so these steps let the reviewer see the main feature anyway.

## Paste this

```
Sovane has no account, login, payment or region lock. It works offline.

START
1. Open the app. A display name is optional. Finish the welcome screen.

BANK SMS WITHOUT ANY BANK MESSAGES
2. Tap the Settings icon at the top of Home, then Bank SMS.
3. In "Paste a bank message", paste:
   Rs.450.00 debited from A/c XX1234 on 22-12-26 to CORNER CAFE via UPI. Ref 635612345678. -Demo Bank
4. Sovane shows 450, Corner Cafe, account 1234. Tap **Expense**. It now appears in the Expenses tab.
   No SMS permission is needed for this.

SMS PERMISSION
5. In Bank SMS, start SMS access. Sovane first shows its own explanation. "Not now" returns with no Android prompt. "Continue" opens the Android prompt.
6. If allowed, payment alerts already on the phone are listed and new ones are checked as they arrive. Messages from ordinary phone numbers are ignored on purpose, so a test text sent from another phone will not appear. Please use the paste box.

MONEY LENT
7. Open the Lend tab and add an entry for a friend. This is only a private note. The app gives no loans and moves no money.

PRIVACY
8. Settings > Privacy policy opens the policy inside the app. Settings > Advanced > Erase all data removes everything.
```

## Sample messages

These are made up. The names, account digits and reference numbers belong to nobody.

Accepted, as spending:

```sms-accept
Rs.450.00 debited from A/c XX1234 on 22-12-26 to CORNER CAFE via UPI. Ref 635612345678. -Demo Bank
INR 1,200.00 spent on your card ending 5678 at CITY FUEL on 21-12-26. -Demo Bank
```

Accepted, as money received (can be matched to a friend named Priya on the Lend tab):

```sms-accept
Rs 2,000.00 credited to A/c XX1234 on 22-12-26 from PRIYA via UPI. Ref 635698765432. -Demo Bank
```

Ignored, on purpose:

```sms-ignore
123456 is your OTP for a transaction of Rs 999. Do not share it with anyone.
Get flat 50% off on your next order. Use code SAVE50. T&C apply.
```

`npx tsx scripts/play-store/check-docs.ts` runs every sample through the app's real parser. Run it again after any change to SMS parsing. Then try the first sample once in the final build, because the script does not test the paste box itself.
