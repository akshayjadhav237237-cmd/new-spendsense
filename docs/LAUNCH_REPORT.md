# Sovane 2.14.0 (35): launch report

29 December 2026, branch `handoff-wip`.

## Verdict: not ready for Google Play yet

The code builds and passes every automated check. It has not run on a real phone, and the owner's steps below are open.

## Decisions used

- No paid version in 2.14.0. It launches free.
- The SMS view is inside Expenses, behind an Expenses / SMS switch. The bottom bar keeps five tabs.
- `origin/launch-audit` is a separate line of work and was not touched.

## SMS and lending

- Auto-add only adds payments to clear shops. A payment to a person, or to a payee the app does not recognise, waits in Expenses → SMS. This means some small shops will wait too.
- A message can be saved as an expense, a loan or a repayment. It can be moved or undone later, and the old record is replaced in the same step.
- Money received can't be saved as an expense. A foreign payment asks for the amount charged. Undo keeps a loan that already has repayments.
- **View** on the notice closes Settings and any sheet, opens Added from SMS and outlines the new entries.
- Settings → Bank SMS and Expenses → SMS use the same cards.

## Checks

| Check | Result |
|---|---|
| Lint and types | Pass |
| Unit tests | 51 of 51 files |
| End-to-end suites | 6 of 6 |
| Screen regressions | 15 of 15 |
| Accessibility | 2 of 2 suites |
| Database upgrades, themes, store texts | Pass |
| Android debug build, Kotlin tests, Android lint | Pass in GitHub Actions |
| Android release bundle, permissions, 16 KB pages | Pass in GitHub Actions, with a throwaway key |
| Real phone, `docs/DEVICE_VERIFY_LATER.md` | **Not run** |

## Left for the owner

1. Search "Sovane" and "Solvane" on the IP India trademark register, classes 9 and 36. The app ID cannot change after publishing.
2. Put the privacy page online and paste its link into Play Console.
3. Give Play Console a developer email. It is shown publicly.
4. Record the SMS demo video on a phone with a real bank SMS.
5. Have fluent Hindi and Marathi readers check those listings.
6. Check on Google's SMS permission page that "SMS-based money management" is still allowed.
7. If the developer account is personal and created after 13 November 2023: run a closed test with 12 testers for 14 days in a row.
8. Build the signed app bundle on the PC, where the keystore is. Check which file `storeFile` points to first, because two have been mentioned: `D:\Akshay\Keys\spendsense-release.jks` and `D:\Akshay\Keys\v2\spendsense-upload.jks`.

**On the current 2.13.1 app:** keep SMS auto-add off, and do not use "Restore last backup" or "Erase all data". Sovane installs as a separate, empty app, so data moves by backup file.
