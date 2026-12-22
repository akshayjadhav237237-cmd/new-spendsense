# Closed testing and production access

## Does this apply to you?

Yes, if your Play developer account is a **personal** account created **after 13 November 2023**. You need a closed test with **at least 12 testers who have been opted in for the last 14 days without a break** at the moment you apply. Organisation accounts and older personal accounts can skip it. Source: [answer/14151465](https://support.google.com/googleplay/android-developer/answer/14151465).

- Internal and open testing do not count.
- Someone who leaves before 14 days does not count. If they come back, their 14 days start again.
- Approval is not automatic. Google can ask for more testing if testers barely used the app.

Invite about 20 people so that a few can drop out.

## Steps

1. Finish the App content section. Closed testing is reviewed too, and that includes the SMS declaration.
2. Optional: upload to **Internal testing** first and install it on your own phone. Work through [DEVICE_VERIFY_LATER.md](../DEVICE_VERIFY_LATER.md).
3. Testing → Closed testing → Create track. Choose countries, including India.
4. Add testers by email list or Google Group. They need the Google account they use on Play.
5. Upload the signed `.aab`, add release notes and send it for review.
6. When it is approved, send testers the opt-in link with the text from [tester-feedback.md](tester-feedback.md).
7. Write down the day the 12th tester opted in. Day 14 counts from there.
8. Upload fixes to the same track whenever you need to. That does not restart the 14 days.
9. Dashboard → Apply for production. You will be asked how you found testers, how they used the app, what they said and what you changed. Use your notes and be specific.
10. After approval, promote the tested bundle to production. Start with a small share of users if Console offers a staged rollout.

Don't pay for testers or use accounts nobody uses. Low engagement is one of the reasons Google gives for asking for more testing.

## Release notes for 2.14.0

```
First test release of Sovane.
- Bank and UPI SMS become expenses you approve, on your phone
- Paste a bank message if you don't want to give SMS access
- Track money lent to friends, split bills and share statements
```
