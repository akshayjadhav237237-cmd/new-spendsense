# Sovane (formerly SpendSense): handoff

Written 28 December 2026. Read sections 1 and 2 before touching any code.

> **Update, 29 December 2026.** Sections 3 and 6 are done, except item 18 (the phone test). The current state is in [docs/LAUNCH_REPORT.md](docs/LAUNCH_REPORT.md). Sections 2 to 6 below are kept as history. Sections 7 and 8 still apply.

## 1. Where things stand

- Offline Android app for expenses and money lent to friends. React 18, TypeScript, Vite, Tailwind 3.4, Capacitor 7, SQLite.
- GitHub: `akshayjadhav237237-cmd/new-spendsense`. Owner's PC copy: `C:\Users\aksha\Desktop\new-spendsense`.
- Last released version: **2.13.1 (versionCode 34)**, `main` at `4b05847`. It is a test build and still uses the old name.
- In progress: launch audit fixes and the rename to **Sovane**, planned as **2.14.0 (versionCode 35)**.
- **Not finished, not fully reviewed, not released.** Nothing from the audit fixes has been tested on a phone.

## 2. Two things to sort out first

### 2.1 Start from `handoff-wip`

All the audit-fix code is on GitHub in one branch: **`handoff-wip`**. The last code commit is `5904b78`; the commit after it only adds this file.

```bash
git fetch origin handoff-wip
```

```bash
git switch handoff-wip
```

It combines five local branches, which were not pushed separately:

| Part | Contents | State |
|---|---|---|
| `launch-audit` (local) | Rename, Hide amounts helper, store docs, release checks in CI | Committed |
| `fix-money` | Money, loans, splits, budgets, recurring, widget | Committed by its agent |
| `fix-data` | Backup, restore, erase, database recovery | Last commit is unfinished work |
| `fix-sms` | SMS parser, auto-add, paste box | One unfinished commit |
| `fix-ui` | Visual fixes, privacy policy, voice notice | Last commit is unfinished work |

The four fix agents stopped partway when they hit a usage limit. None of them wrote a final report.

### 2.2 GitHub has a different branch with the same name

`origin/launch-audit` (`51599ab`, 24 December) is separate work by another agent.

| | Local work (`handoff-wip`) | `origin/launch-audit` |
|---|---|---|
| Built from | `main` 2.13.1 | older `feature-2.13` (`21b1977`), so it lacks four commits on `main` |
| Name and app ID | Sovane, `com.sovane.app` | SpendSense, `com.spendsense.app` |
| Version | still 2.13.1 (34), to become 2.14.0 (35) | 2.13.0 (33), already used by an earlier release |
| Pro and Play Billing | not included | Billing 8.3.0, Pro screen, in-app review |
| Launch report | not written | `docs/LAUNCH_REPORT.md`, verdict "No-go for production" |

- **Do not force-push over `origin/launch-audit`, and do not merge the two blindly.** A trial merge of local `launch-audit` with it conflicted in 15 files. A trial with all fixes included conflicted in 34.
- Recommended: use `handoff-wip` as the base. Copy over only what the owner wants from the other branch, such as Pro.
- **Owner decision needed:** is Pro (paid upgrade) in this release? My recommendation was to launch free and add it later. The owner has not answered.

## 3. New requests from the owner (not started)

### 3.1 Money lent is added as an expense

**Problem.** With auto-add on, when the owner lends money the bank sends a debit SMS, and the app adds it to Expenses without asking. It should ask, or record it under Lend.

**Cause.** In `src/features/sms/smsQueueSync.ts`, auto-add treats debits as expenses. Only credits are compared with loans, through `autoRepaymentTarget` in `repaymentMatch.ts`, to record repayments. Nothing checks whether a debit is money going to a person. The unfinished SMS work adds caution (duplicates, foreign currency, unclear messages) but **does not fix this**.

**Owner's idea.** A separate tab where these SMS entries can be monitored.

**Suggested design**

1. Add an **SMS activity** view with two sections:
   - **Needs review:** entries waiting for a decision.
   - **Added automatically:** what auto-add did, newest first, showing amount, name, date and where it went.
2. Actions on each entry: **Expense**, **Lent to someone**, **Borrowed**, **Repayment**, **Ignore**. For money lent, pick or create the person, then create the loan.
3. Entries already added can be **moved or undone**. Moving an expense to Lend must delete the expense and create the loan in one transaction, so money is never counted twice.
4. Do not auto-add a debit that looks like a payment to a person. Send it to Needs review. Signals: the name matches someone in Lend, or it is a person's name or personal UPI ID instead of a shop. **When unsure, ask.**
5. Optional: remember the choice for a person, only after the owner confirms.

**Build notes**

- The table is `sms_inbox`, with statuses `pending`, `approved`, `rejected` and `auto_added`. The current screen is `src/features/sms/components/SmsInboxSheet.tsx`, opened from Settings → Bank SMS.
- `sms_inbox` has no link to the expense, loan or payment it created. Moving and undoing need one, for example `linked_type` and `linked_id` through a new migration. Include the new columns in backup and restore.
- Rows added before that change have no link. Match them only when amount, date and the "Auto-added SMS" note agree on exactly one expense. Otherwise ask.
- The bottom bar already has five tabs: Home, Expenses, Lend, Summary, Chat. **Ask the owner** whether they want a sixth, or this view inside Expenses with an "SMS" switch at the top. I suggest the second, because six tabs is tight on small phones.

### 3.2 The "View" button on the auto-add notice does nothing

**Reproduced in a browser.** The notice is "Added from SMS: 1 spend" with a **View** button.

| Where the owner is | Result of tapping View |
|---|---|
| Home, nothing open | Works, goes to Expenses or Lend |
| Settings open | The tab changes behind Settings, which stays on top, so it looks broken |
| Already on Expenses | Nothing visible happens |

Bank SMS and other sheets probably behave the same way, but only Settings was tested. The owner has not said which case they hit.

**Cause.** `src/features/sms/useSmsBackgroundSync.ts` only sends a `spendsense:open-tab` event. `src/core/nav/NavShell.tsx` changes the tab but does not close open sheets or show the new entries.

**Fix.** View should close any open sheet, open the new SMS activity view at "Added automatically", and highlight the new entries. Pass their IDs in the event.

### 3.3 Done when

- A bank debit to someone in Lend is never silently added as an expense.
- Moving an entry between Expenses and Lend leaves both totals right, and can be undone.
- View works from every tab, with any sheet open, and when already on Expenses.
- Tests cover: debit to a known person, debit to a shop, moving, undoing, backup and restore, and View with a sheet open.

## 4. Work done

"Tested" means an automated test covers it on `handoff-wip`. Nothing here has been checked on a phone, and the Kotlin changes have **not been compiled**, because there was no Android SDK.

### Rename
- App is now **Sovane**, app ID `com.sovane.app`. On 22 December, India and US Play searches showed no app with that name and the ID was unused.
- Kept on purpose so old data and backups still work: the `com.spendsense.app` code package, database `spendsense_v2`, `spendsense_*` keys, and the backup format markers. **Do not rename these.**

### Backup, restore and erase (tested)
- "Restore last backup" can no longer pick an empty or altered snapshot.
- A damaged database is really replaced. A failed open is retried once.
- Backups now include splits, subscriptions, reminder data, learned categories and SMS records, never message text.
- Restoring an older backup no longer moves due dates or balances backwards.
- One shared "erase everything" also clears files, queues and notifications.
- Import checks: size limit, safe receipt paths, spreadsheet formula protection, and a backup cannot switch auto-add on.

### Money (tested)
- Undoing a returned loan removes its settlement payment. Decimal final payments work.
- Editing or deleting a split expense updates friends' loans.
- Missed recurring expenses are added on their own dates, and the 31st is kept.
- Borrowed money no longer counts as owed to you or gives a "fully settled" statement.
- No invented default budget. Months are compared over the same number of days. Goals complete only at 100%.
- Widget uses the chosen currency and your share of splits.
- "Made with Sovane" and the Play link appear on statement text and PDF.

### SMS (tested in TypeScript, committed as unfinished work)
- Better parsing of credits, future mandates, refunds, failed payments and foreign currency.
- Personal phone-number senders are ignored. Message text is not stored.
- Auto-add respects when it was switched on, and avoids duplicates after a restore or late delivery.
- "Paste a bank message" box, and "Turn on SMS import" in the empty Bank SMS screen.

### Screens (tested in a browser)
- Android Back closes the Home + menu first. Long totals are shortened, not cut off.
- Nothing runs off a 320px screen. Hide amounts covers on-screen and screen-reader text.
- Privacy policy in Settings, voice notice before the first microphone request, SMS setup card on Home.

### Speed and crashes
- The subscription check that froze Home now remembers name comparisons. A trial of this idea was 13 to 23 times faster. The final version was not re-timed.
- The crash screen's emergency backup uses the proper Android save. Needs a phone check.

### Store and release
- `docs/play-store/`: listing in English, Hindi and Marathi, privacy page, data safety, SMS declaration, financial features, content rating, reviewer steps, closed testing guide.
- CI job builds the real release version and checks permissions and 16 KB alignment. **It has never run.**

## 5. Test results on `handoff-wip`

Run on the same code as `5904b78`, except where marked.

| Check | Result |
|---|---|
| Lint | Pass |
| Unit tests | 50 of 50 files pass |
| End-to-end suites | 5 of 6 pass |
| Accessibility suites | 2 of 2 pass |
| `npm test` overall | **Fails** (3 of 4 sections) |
| Screen regressions (`scripts/qa-ui-regressions.ts`) | 11 of 11 pass |
| Store docs check | Pass |
| Migration and theme tests (before the last commit, which only touched tests) | Pass |
| Main JS bundle (before the last commit) | 395.58 KB, up from 358.54 KB in 2.13.1 |
| Android build, Kotlin tests, release bundle, phone | **Not run** |

**The failing check** is "Bug 12" in `scripts/qa-q3-bugs-regression.ts`. A sheet is covering the "Actions for Meera" button when the test taps it. It also fails on `fix-ui` alone, so merging did not cause it. Likely, but not confirmed: the test's own sideways drag counts as a tap and opens the loan's sheet. Check whether that also happens on a phone. If it does, fix the app, not the test.

## 6. What's left

### Finish the audit fixes
1. Resolve the Bug 12 failure.
2. `AndroidManifest.xml`: set `allowBackup="false"`. It is still `true`, and the release check requires `false`.
3. `backup_rules.xml` and `data_extraction_rules.xml`: exclude everything (`path="."`) in the `file`, `external` and `device_*` areas too. Automatic backups in `files/backups` can still reach cloud backup today.
4. Remove the daily background job that does nothing: `BootReceiver.kt`, `ReminderWorker.kt` and `MainActivity.java:125`. Cancel the existing job (`SpendSenseReminderWork`) for current installs.
5. `piiRedactor.ts`: also hide UPI IDs, notes, shop names and payees in logs.
6. `v1Migration.ts:219,252`: replace the remaining own-property checks with `Object.hasOwn`, or confirm they are already safe.
7. Merge the two copies of the budget rule: `src/features/home/monthlyBudget.ts` and `src/features/budgets/monthlyBudget.ts`.
8. Add `scripts/qa-ui-regressions.ts` to the main test run.
9. Review the whole diff `4b05847..handoff-wip` with fresh eyes, above all the unfinished commits on `fix-sms`, `fix-data` and `fix-ui`.
10. Compile and run the Kotlin tests in CI. The Kotlin and TypeScript SMS parsers must behave the same.

### Build the new requests
11. Section 3: SMS activity view, lending entries, and the View button.

### Release
12. Get owner decisions on Pro, on the tab placement, and on `origin/launch-audit`.
13. Retake store screenshots and the feature graphic. The current ones show the old name. Scripts: `scripts/play-store/capture-store-screenshots.ts`, then `render-feature-graphic.ts`.
14. Update the listing and privacy text if section 3 changes behaviour.
15. Bump to 2.14.0 (35) with `scripts/bump-version.ts`. Update CHANGELOG and README.
16. Run every check, then the CI release job.
17. Write `docs/LAUNCH_REPORT.md` with a Go or No-Go verdict.
18. Work through `docs/DEVICE_VERIFY_LATER.md` on a real phone.

### After launch (optional)
- Remove unused icons, splash images and `@material-symbols/svg-400` and `@fontsource-variable/inter`. Check each for use first.
- Load only recent expenses on Home, and reduce the startup bundle.

## 7. What only the owner can do

1. Search "Sovane" and "Solvane" on the IP India trademark register, classes 9 and 36. The app ID cannot change after publishing.
2. Put the privacy page online and paste its link into Play Console.
3. Give Play Console a developer email. It is shown publicly.
4. Record the SMS demo video on a phone with a real bank SMS.
5. Have fluent Hindi and Marathi readers check those listings.
6. Check on Google's SMS permission page that "SMS-based money management" is still allowed.
7. If the developer account is personal and created after 13 November 2023: run a closed test with 12 testers for 14 days in a row.
8. Build the signed app bundle on the PC, where the keystore is. Check which file `storeFile` points to first, because two have been mentioned: `D:\Akshay\Keys\spendsense-release.jks` and `D:\Akshay\Keys\v2\spendsense-upload.jks`.

**On the current 2.13.1 app:** keep SMS auto-add off, and do not use "Restore last backup" or "Erase all data". Sovane installs as a separate, empty app, so data moves by backup file.

## 8. Rules for the next agent

- Never commit to or merge into `main`, and open no PR, unless the owner says so.
- Never read, print or commit `android/keystore.properties`, any `.jks` file or any password.
- No `INTERNET` permission. The offline promise is the main selling point.
- Commit as `akshayjadhav237237-cmd <237260077+akshayjadhav237237-cmd@users.noreply.github.com>`.
- Keep CRLF line endings. No redesign and no unrelated refactoring.
- Colours only from theme tokens. Text sizes only from the `type-*` classes. No emojis. No raw `console`; use `logWarn` or `logError`.
- Format money with `formatINR`. Show it with `<Money>`, or `useMoneyText()` / `moneyText()` from `@/core/privacy` where a component can't go.
- Tap targets at least 44px. Icon-only buttons need an `aria-label`.
- Keep "indigo" in `src/features/categorize/dictionary.ts` and `src/features/sms/parser/patterns.ts`. It is the airline.
- Every bug fix needs a test. Never say a check passed without running it.

```bash
npm ci
```

```bash
npm run lint
```

```bash
npm test
```

```bash
npm run test:migrations
```

```bash
npm run test:theme
```

```bash
npx tsx scripts/qa-ui-regressions.ts
```
