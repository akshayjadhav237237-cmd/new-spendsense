# Data safety form

Play Console → Monitor and improve → Policy and programs → App content → Data safety. Google's guide: [answer/10787469](https://support.google.com/googleplay/android-developer/answer/10787469). Every app must fill in the form, including apps that collect nothing.

## Answers

| Question | Answer |
|---|---|
| Does your app collect or share any of the required user data types? | **No** |
| Is all of the user data encrypted in transit? | Not asked after "No". The app sends nothing. |
| Do you provide a way for users to request that their data is deleted? | Not asked after "No". There is no account and we hold no data. |
| Privacy policy | The address of the page from [privacy-site/](privacy-site/) |

## Why "No" is the right answer

Google's words are narrow. "Collect" means sending data from the app off the phone. "Share" means passing it to a third party, and that can include another app on the same phone. A transfer the user starts and would expect is not "sharing", and neither is one covered by a clear in-app disclosure and consent. ([answer/10787469](https://support.google.com/googleplay/android-developer/answer/10787469), [developer.android.com guide](https://developer.android.com/privacy-and-security/declare-data-use))

| Feature | Where the data goes |
|---|---|
| Expenses, people, loans, budgets, goals | The app's private storage on the phone |
| Bank SMS | Read on the phone. Sovane keeps the amount, merchant, date, direction, sender name, last digits of the account and reference number. It does not store the message text. Messages from personal phone numbers, OTPs and offers are ignored. |
| Pasted bank message | Handled the same way as an SMS |
| Receipt scan | The ML Kit text reader is built into the app and runs on the phone. The app has no internet permission, so the library can't upload anything. |
| Voice entry | The phone's own speech service, often Google's, listens and may send the audio to its servers. Sovane gets only the text and saves no audio. See below. |
| Contact picker | Android returns only the person the user taps. There is no contacts permission. |
| Reminders and statements | Sovane opens the app the user picks with the text or file ready. The user presses send. |
| Backups | Files on the phone, or shared by the user. Android's cloud backup is switched off for the app (`allowBackup="false"`). |

## The voice question

This is the one answer that needs judgement. Android says its speech recogniser "is likely to stream audio to remote servers" ([SpeechRecognizer](https://developer.android.com/reference/android/speech/SpeechRecognizer)).

"No" fits because the user taps the microphone themselves, Sovane explains the speech service before the first use, and the service belongs to the phone, not to Sovane. **It depends on that explanation being in the app.** Check it in the build you upload.

If Google disagrees, or you want the cautious answer, declare this instead:

- Collected: No. Shared: **Yes**
- Data type: Audio → Voice or sound recordings
- Purpose: App functionality
- Optional: Yes, users can choose

## Fill in the form again if you add

Internet access, crash reporting, analytics, ads, cloud sync, a login, Play Billing or in-app reviews. Any of these can make "No" untrue.
