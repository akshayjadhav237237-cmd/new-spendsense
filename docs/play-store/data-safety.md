# Data safety form

Play Console → Policy and programs → App content → Data safety.

Google counts data as "collected" only when it's sent off the phone by your app or by a library inside your app. SpendSense has no internet permission, so it can't send anything. Data the user chooses to share (a backup file, a statement, a reminder message) is a user-initiated transfer and isn't "collected" or "shared" either.

## Answers

**Does your app collect or share any of the required user data types?**
No.

That's the whole form. After answering "No", Console skips the per-data-type questions.

**Is all of the user data collected by your app encrypted in transit?**
Not asked when you answer "No" above. If Console asks anyway, there's nothing in transit.

**Do you provide a way for users to request that their data is deleted?**
Not asked when nothing is collected. In-app deletion exists anyway (Settings → Erase all data).

## Why each feature still fits "No"

| Feature | Where the data goes |
|---|---|
| Expenses, loans, people, goals | App's private storage only |
| SMS import | Read and parsed on the phone. Only amount, merchant, date, direction and last 4 digits are kept. Nothing is sent. |
| Receipt scan | Bundled ML Kit library reads the text on the phone. The app has no internet permission, so the library can't report anything either. |
| Voice entry | Handled by the phone's speech service (a separate app, usually Google). SpendSense gets text back. Google's own policy covers that service, not this form. |
| Contact picker | Android's picker returns the one contact the user taps. No contacts permission. |
| Reminders | Opens SMS or WhatsApp with text filled in. The user sends it. |
| Backups | Files the user saves or shares. User-initiated. |

## If anything changes later

If you ever add internet access, crash reporting, analytics, ads, cloud sync or a login, these answers will no longer be true. Update the form before releasing that version.
