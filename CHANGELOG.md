# Changelog

Notable changes to Sovane (formerly SpendSense). The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.14.0] — December 2026

### Changed
- Renamed app to **Sovane** (`com.sovane.app`). Existing database, key names and backup format markers stay compatible.
- Consolidated monthly budget lookup into `src/features/budgets/monthlyBudget.ts` and removed the unused `BootReceiver` / `ReminderWorker` daily background job (legacy `SpendSenseReminderWork` is cancelled on launch).
- Added Play Store listing docs (`docs/play-store/`), privacy policy entry in Settings, voice notice before first microphone request, and SMS setup card on Home.

### Added
- **SMS view** inside Expenses (`Expenses | SMS` switch): messages **To review**, and everything **Added from SMS** with ways to move or undo it. Settings → Bank SMS uses the same cards.
- Auto-add only adds payments to clear shops. Money sent to a person, or to a payee the app does not recognise, waits for you. **Add all as expenses** leaves those out too.
- A message can become an expense, a loan or a repayment, and can be moved or undone in one step, so money is never counted twice (`linked_type`, `linked_id`, migration `004_sms_links`; included in backups). Money received can't become an expense, foreign payments ask for the amount charged, and Undo keeps a loan that already has repayments.
- "Paste a bank message" box in SMS review, and **Turn on SMS import** when SMS access is off.

### Fixed
- **View** button on the auto-add SMS notice now closes open sheets/Settings, opens `Expenses -> SMS -> Added from SMS`, and highlights the new entries even if you were already on Expenses.
- Sideways drag across a lending card no longer fires a synthetic click that opens the borrower profile sheet (Bug 12).
- Android backup hardening: `android:allowBackup="false"`, full `file`, `external`, and `device_*` exclusions in `backup_rules.xml` and `data_extraction_rules.xml`.
- Redacted UPI IDs, merchants, payees, shop names, and free-text notes in logs (`piiRedactor.ts` and `StorageAndSecurityLogic.kt`).
- Money, backup, restore, erase, SMS parser, and UI audit fixes inherited from `handoff-wip` (see `HANDOFF.md`).

## [2.13.1] — December 2026

### Changed
- Hide amounts shows ₹•••• in place of each amount instead of a blur, which looked smudged on phones. Tap an amount to see it for 2 seconds.

## [2.13.0] — December 2026

### Changed
- Selectors slide: the highlighted pill glides between options everywhere (Summary, Lend, budgets, Settings, the bottom bar).
- Summary: the spending breakdown is redesigned. Tap a slice or a row to see that category in the centre; tap again for the total. Last 90 days uses the same bar chart as By category, and you can drag across it to see each day.
- Settings: purple is gone (black is the only colour), Light/Dark is a small Dark mode switch, and rows are evenly spaced.
- Hide amounts now hides every amount in the app, with soft rounded blur.
- Faster start: less code loads before Home appears and background work waits until Home is on screen.

### Fixed
- The new app icon now shows on phones (old icon files were overriding it), and widget buttons are bigger.
- Card borders and dividers are visible in light mode.
- Turning haptics or Hide amounts on or off takes effect right away.
- Voice: tries online recognition first, so Hindi works without the offline pack; network problems no longer say the speech pack is missing.
- Statements no longer mix money you borrowed into what you lent, and use the right number format for non-rupee currencies.
- Budgets: "this month" instead of "this monthly", and + lets you pick the category.
- Expenses category chips stay inside the header card when scrolled.

## [2.12.0] — December 2026

### Changed
- Home: the Add pill is gone. A + button docked on the bottom bar (Home only) opens a quick menu: add expense, I lent, I borrowed, add by voice.
- Home: Recent shows only whole rows, so the last one is never cut in half.
- Settings is simpler: currency shown as symbols, Light/Dark shown as a sun and a moon, the Name field has a border, and budgets, wallets, backups, category rules, reminder history, the error log and Erase all data now sit under a collapsed Advanced section.
- Data & backups is simpler: Back up now, Restore from a file, Export JSON or CSV, your backups list, and everything else under More options.

### Fixed
- SMS auto-add no longer adds old messages. Only messages received after you turn it on are added automatically; older ones wait in the inbox for review.

## [2.11.1] — December 2026

### Fixed
- Expenses: the total at the top now matches what you're looking at (selected rows, or your filters) instead of always showing the whole month.
- The currency you pick is now used everywhere: statements, the Lend and Payment amount fields, reminder messages, split, the recap image and chat. Amounts under 1 are allowed.
- Receipt scan no longer reads any "more …" as More Retail or any "social" as Social.
- SMS auto-add can't be switched on until SMS permission is granted, and its switch is easier to tap.
- "Open settings" from a permission prompt now opens the app's Android settings.
- New contacts with no repayment history show "No score yet" instead of "100/100 Excellent".
- Turning a quarterly subscription into a recurring expense now says it isn't supported yet, instead of saving it as monthly.
- Receipt viewer no longer covers the delete confirmation. The "Other" payment mode shows its proper label.
- A graph label that was invisible in dark mode, calendar shades that looked the same, and "1 spends".
- Small buttons made easier to tap (goal Add, pie legend, split amounts, reminder times, chips).
- No purple flash or dark status bar on first launch.
- Merging a backup no longer shows its note in red.

### Removed
- Three unused files.

## [2.11.0] — December 2026

### Changed
- New installs start in Light mode with the Black colour. Purple, Dark and System are still in Settings.
- Home stays still and only the Recent list scrolls. The + is now an Add button between your balances and Recent. The header shows the date and "Hi, <name>" instead of an initials circle.
- Lend: cards are about half as tall. Money you borrowed has its own "You borrowed" section. Due dates now show "Due in 3 days", "Due today" or "Overdue by 2 days" in colour.
- Split: three modes (Equal, Custom, Percent). The last person fills in automatically, and Percent has − / + buttons.
- Tapping an expense opens its details. Edit, Split, Receipt and Delete are there.
- Category buttons in the expense form are smaller. Settings → Appearance → Category buttons can show icons only.
- Settings save on their own. The Save buttons are gone and the currency change now sticks everywhere.
- Toasts are a small pill that goes away sooner. Repeats update the same toast instead of stacking.
- Summary:
  - The category graph shows one category at a time.
  - Budgets fold to the top 3.
  - The calendar is calmer and lists a day's spends right under it (no popup, no Top day / Days / Per day boxes).
  - The pie legend is simpler.
  - Savings goals are compact, with "Save ₹X/day".
- Statements save into Downloads/SpendSense/Statements/<person>/<date>.
- New light glass app icon.
- SMS: repayments from people who owe you are recorded on their own when the name matches one person, and the app tells you what it added. A money-received SMS no longer shows up twice, and SMS repayments show a small message icon instead of a long note.

### Fixed
- Other tabs going blank until you restart the app, and a blank screen when coming back from recents.
- The last card on Lend (and other tabs) hidden behind the bottom bar.
- Onboarding didn't show after reinstalling, because Android restored old app storage. App storage is no longer backed up.
- The teal text-cursor handle is now neutral.
- Receipt scan of PhonePe, GPay and Paytm screenshots no longer uses "Bill Payment Successful" as the merchant. It uses the "Paid to" name or leaves it empty.
- Expanded pie slice no longer cut off at the edge.

## [2.10.0] — December 2026

### Changed
- Switching tabs now slides: the current screen slides out and the new one slides in from the side of the tab you tapped. It switches instantly if your phone has "Remove animations" turned on.
- New app font: Inter with optical sizes, the closest open font to the one iPhones use. The ₹ sign now matches the rest of the text.
- The weekly recap image and statements use the same font.

### Fixed
- The + button on Home no longer has a white outline.

## [2.9.0] — December 2026

### Changed
- The weekly recap image now follows light or dark mode, and its labels read "Safe to spend today" and "Made with SpendSense".
- Android notification and widget text is now sentence case ("SpendSense quick add").
- Budget category chips, reminder buttons and the chart legend in Summary are easier to tap (at least 44px).
- Reminder and statement messages end with "Thanks." and a few last labels use sentence case.

### Fixed
- Closing a sheet or dialog now returns focus to the button that opened it, including Add expense.
- Errors and warnings now go to the app's own log file (with personal details removed) instead of the browser console, so Data & backups → Export logs captures them.

### Removed
- Old unused theme colour tokens, duplicate focus-trap and menu-dismiss code, and unused chat suggestions.

### Security
- Updated a build-tool dependency (tar) to fix a reported vulnerability. It was never part of the app itself.

## [2.8.5] — December 2026

### Changed
- Wording across the app is plainer and consistent: sentence case everywhere, "wallet" instead of "account", "backup" instead of "snapshot", "loans" instead of "lendings", and statements say "Lent", "Paid back" and "Still owed".
- Statements and the weekly recap image no longer use all-caps labels. Reminder weekday chips read Mo Tu We Th Fr Sa Su.
- The data-error screen now explains the problem in plain words.
- Remaining small buttons in receipts, reminders, subscriptions, backups and toasts are easier to tap (at least 44px).
- Colours and text sizes on the remaining screens now follow the theme and type scale, so Black and Purple look consistent in light and dark mode.
- A completed savings goal shows a single "Done" label.

### Fixed
- Chat: "days left this month" now counts today, and "biggest expense" uses your share of split bills.
- The chat typing bubble matches the assistant's message bubble.

### Removed
- Unused components and code (offline banner, count-up animation, old home graph, goals wrapper and more).

## [2.8.4] — December 2026

### Fixed
- Black theme, dark mode: switches that are on now show a dark knob instead of a white knob on a white track. Pressed buttons in the account and recurring payment forms no longer turn white-on-white.
- The + buttons and send button no longer cast a white glow in Black dark mode.
- Delete buttons have readable text in dark mode, and "Overdue" on statements is readable on the dark statement.
- The second line in the spending chart and the green savings goal bar show again.
- The crash screen's erase button says "Erase all data" instead of "Erasing..." before you tap it, and the crash screen now appears above any open sheet.
- Split expenses count only your share in budget alerts, the highest/lowest sort and the total of selected expenses. The split icon no longer shows on expenses that aren't split.
- Borrowed loans say "borrowed" instead of "lent" on the loan card.
- Loan and payment dates no longer jump back a day between midnight and 5:30 am.
- Choosing AED during setup now selects it in Settings too.
- "Category budgets" in Settings no longer shows your overall monthly budget next to it.
- If there is no wallet to save an expense to, you now see a message instead of nothing happening.
- Chat answers appear faster.
- Weekly recap says "Saved to Documents" when it saves instead of sharing, and no longer claims an image was downloaded when nothing was saved.
- Statements no longer print a random "Verification ID" that changed every time.
- Resetting learned category rules uses the app's own confirm dialog. The two "Back up now" buttons on the Backups screen now have different names.
- The home screen widget's buttons are taller and its small text is easier to read.

### Removed
- The background job no longer copies the raw database file into public Documents. The app couldn't restore from that copy, and it left your data where other apps could see it. Your normal backups are unchanged.
- Nine unused screens and helpers, and two duplicate widget drawables.

## [2.8.3] — December 2026

### Fixed
- Scanning a receipt or bank SMS on the phone no longer fills in made-up sample data. Samples now appear only in the developer build and the browser preview.
- Money you borrow shows with a + on Home instead of a −.
- Voice entry no longer picks a category that doesn't exist, and keeps today's date late at night. Saying "no" is no longer read as the number 9.
- Lending form: the phone field only takes digits and phone symbols, and an incomplete number is caught before saving.
- Marking a loan as settled can be tried again if it fails, instead of the button staying stuck.
- A statement no longer shows the wrong balance when its payments fail to load. You get a clear message, and Save and Share stay off.
- WhatsApp reminders from the reminder sheet and the reminder engine open the chat the same reliable way, with a clipboard copy as backup.
- Erase all data and Factory reset now also clear splits, reminders, SMS inbox, subscriptions, budgets, merchant rules and streaks, and the welcome screen shows again afterwards.
- Making an existing account the default from its edit form works, and a failed save keeps the form open.
- Starbucks messages count as Coffee, not Food.
- Theme colours that were silently dropped now show: the Weekly recap Share button, savings goal cards, statement totals, the + button and around 30 tinted badges, banners and buttons.
- The selected day on the spending calendar has a visible ring again.
- Recurring payment icons get their category tint back.
- The test helpers used by automated tests are no longer exposed inside the Android app.

## [2.8.2] — December 2026

### Changed
- Settings rows (Bank SMS, Backups, Category rules and the rest) line their text up with the middle of the icon instead of the top.
- A person's loan history in Lend is a plain list of cards, without the dots and line down the side.
- The spending calendar uses three shades instead of four: quiet days, ordinary days and big days.

## [2.8.1] — December 2026

### Fixed
- Black colour: every screen was checked in light and dark mode, and the parts that still used purple or blue now follow it:
  - the calendar heatmap;
  - the borrower timeline and statement amounts;
  - the slight purple tint in card shadows and some grey chips;
  - the phone's own date picker, text cursor and selection handles.
- The selected suggested category (in add / edit expense) showed a blank chip: the name was drawn in the same colour as the chip.
- The count on the selected tab in Subscriptions was invisible.
- Weekly recap showed amounts in a typewriter font.

## [2.8.0] — December 2026

### Added
- Say several expenses in one go ("50 chai, 20 auto and 300 books"). Voice lists each one so you can fix, untick or recategorise it, then adds them all for today or yesterday. Typing works the same way.
- A + button on Home, just above the bottom bar: add an expense, say it, or note money you lent or borrowed without leaving Home.
- New Black colour (Settings, Appearance, Colour): the same look with black instead of purple.
- PDF receipts open inside the app, page by page, with zoom.
- Receipts can be added from the camera, the gallery, or as a file.
- Receipt scan reads amounts written in words ("Three Thousand Two Hundred Fifty Rupees") and payment-app screenshots.
- Try again button when voice doesn't catch what you said.

### Changed
- Split bills show your share in the list ("₹35, of ₹70"), and totals, budgets and Summary count only your share. Friends' shares are already in Lend.
- "Paid with" picks the account, so the expense form doesn't ask twice.
- Selected options (tabs, chips, toggles) are filled with the main colour everywhere, so it's clear what's picked.
- Dropdowns (sort, categories, accounts) open as the app's own menu instead of the phone's black list.
- Notifications after saving disappear after 2 seconds (errors stay 3.5) and have a clear outline.

### Fixed
- Voice said "Speech pack needed" on the second try. The phone's recogniser hadn't finished closing the last try; the app now waits for it and retries once by itself.
- The camera said "Unable to create photo on disk" and opened the gallery instead.
- Receipt scan took a bank account number (8022) as the amount instead of ₹3,250.
- "Save" on a receipt (and file exports) now saves to Download/SpendSense where the Files app can see it.
- Zooming out on a receipt left it half off screen; the receipt view also hid its buttons under the bottom bar.
- "Hide amounts" switched itself on: a hidden 3-finger tap toggled it, which phones with 3-finger screenshots set off. That shortcut is gone.
- The "Select All" button spilled out of its box, the date box in voice entry stuck out of the card, and the send button next to "Or type it" showed cut-off text.

## [2.7.0] — December 2026

### Added
- Lend groups loans by person. Lending to someone again adds to their card instead of stacking a new one; tap "Show loans" to see each loan. Works in Pending, Returned and All.
- One payment from a person can cover several of their loans (oldest paid off first). "Mark all as paid" in the person's menu.
- Remind a person about everything they owe, not one loan at a time. Pick a tone (Reminder, Ask when, Firm) and a length (Short: just the total; Detailed: each loan with date, reason and what's been paid).
- The bell on Lend lists everyone who owes you with their total. Tap a name to write their reminder.
- "Nudge me weekly" now puts a real notification on your phone on the day and time you pick. It stops by itself once the person has paid everything back.
- Savings goals show how much to put aside each day (and week) to make the deadline.
- Summary shows a donut of where the money went for the selected period.
- Chat suggests questions when it's empty.
- Swipe a notification banner left or right to dismiss it.

### Changed
- Summary follows the period you pick (this month, last month, the year) everywhere: top category, the category chart and the comparison.
- The selected tab in Summary and Lend is easier to see.
- Tapping a day on the graphs shows the amount in a row under the chart instead of a popup over it, with a guide line at the day.
- "Who owes me money?" in Chat answers with one line per person and their total.
- Long statements are shared and saved as page images, so the text stays readable in WhatsApp. PDF still keeps it in one file.
- Weekly breakdown reads as a few short lines, with dates for each week.
- "Spent in November" instead of "Total spent", and amounts instead of silly percentages like "794% more".

### Fixed
- The clock and battery icons were invisible at the top of the screen when the phone was in dark mode and the app in light mode.
- Editing one loan and changing the name renamed that person on every loan they had. The loan now moves to the right person instead.
- "Save" on a statement said it was saved but put the file in the app's private folder. It now saves to Download/SpendSense.
- "Full settlement from v1" on imported loans now reads "Paid back".
- A circle on the graphs slid from the top-left corner across the chart when a day was selected.
- The calendar was cut off on narrower phones; it now fits the screen. Top day, Days and Per day sit on one line.
- Graph popups could hang off the edge of the chart.

## [2.6.1] — December 2026

### Changed
- App icon has a liquid glass look: soft gradient tile, frosted bars with a light top edge. Same shape as before. Older Android versions (7.1 and below) keep the flat icon.
- Coloured dots removed from category chips, account chips, split status pills and graph tooltips. The Summary graph colours the category icon instead; the line chart legend uses a short line.
- A solid strip now sits under the bottom nav bar, so lists no longer show below it.

### Fixed
- Switches (Block screenshots, Hide amounts, reminder settings and others) had no visible knob and looked like grey blobs.
- The selected pill in segmented controls (Light / Dark, This month / Last month…) wasn't evenly spaced inside its track.

## [2.6.0] — December 2026

Getting ready for Google Play.

### Changed
- Reminders no longer send SMS in the background. SpendSense opens your SMS app or WhatsApp with the message written, and you press send. Due reminders now show up as a nudge when you open the app.
- The reminder sheet is simpler: preview the message, edit it if you like, pick SMS, WhatsApp or Copy.
- Reminder messages greet people by first name and read like a normal text.
- Picking a contact uses Android's own picker, so the app no longer asks for access to all your contacts.
- New app icon, splash screen and favicon.
- Text across the app rewritten in plain language: no jargon, sentence case, shorter errors.
- Borrower profile: "Pays back on time" instead of credit-style wording; chips read "80% on time", "Pays in ~11 days", "2 open".
- Summary compares amounts instead of showing silly percentages (like "1216% more") when last month was small.
- The year tab in Summary follows the current year instead of a fixed 2026.
- Chat answers sound more natural.
- Targets Android 16 (API 36).

### Fixed
- SMS access was never actually requested on a phone, so SMS import couldn't be turned on. An explanation screen now comes first, then Android's prompt.
- Sample receipts in the scanner were visible in release builds.
- The web favicon was missing.
- Receipt scanning library updated so it meets Play's 16 KB page size rule. CI now checks this on every build.

### Removed
- `SEND_SMS`, `READ_CONTACTS` and `READ_PHONE_STATE` permissions.

### Docs
- `docs/play-store/`: store listing, Data safety answers, SMS permission declaration with a demo video script, a publishing checklist, screenshots and a feature graphic.
- `PRIVACY.md` rewritten as a plain privacy policy, usable as the Play Store policy.

## [2.5.0] — December 2026

### Changed
- Palette made quieter: neutral off-white / near-black background, one muted indigo accent, graphite hero cards. Warning, success and error tints are softer everywhere.
- The remaining sheets follow the same minimal glass style: SMS inbox, repayment matches, split bill, voice entry, borrower profile, category budgets (now the same list as the Summary screen), data and backups, goals, reminders, wallets, recurring expenses and the segmented controls.
- Labels are sentence case instead of small uppercase captions; corner radii are consistent.
- Data & Backups no longer repeats its title and uses shorter button labels.

### Fixed
- Home header cut off the default name "SpendSense".
- Split indicator and category/time on expense rows no longer get clipped on 360 px wide screens.
- Goal colour swatches were duplicated or invisible after the palette change.
- Category graph end labels ran off the right edge.
- "Add Rule" button wrapped onto two lines.

## [2.4.0] — December 2026

### Changed
- Full visual redesign: minimalist layout with an iOS-style liquid glass look. Translucent surfaces sit over a neutral background, with one muted indigo accent and a graphite hero card.
- Home now shows one hero card (safe to spend), two small tiles (to collect, you owe), an upcoming-bill row and the recent list. The quick-action grid, 30-day graph and duplicate cards are gone.
- Expenses, Lend, Summary, Chat and Settings were rebuilt around single-line rows, short labels and one glass list per group. Counts, helper captions and repeated badges were removed.
- Navigation is a floating glass bar; bottom sheets, menus, dialogs and toasts use the same glass style. The add button sits in the header instead of a floating button that covered row amounts.
- Add-expense sheet: categories are wrapped chips (no clipped names), payment method is a segmented control, section headings removed.
- Chat input placeholder shortened to "Ask anything" so it is no longer cut off.

### Fixed
- SMS detection now syncs when the app opens and each time it returns to the foreground. Before, messages received while the app was closed were only imported after opening Settings > Detected SMS Inbox.
- Floating action button no longer covers amounts and row menus.
- Truncated merchant names, wrapped month titles, clipped tab labels in Subscriptions, and 2-line menu items.
- Weekly Recap opened behind the navigation bar, hiding its buttons; it now renders above everything.
- Weekly Recap daily bars were invisible (invalid colour class).
- Switch "off" state looked disabled.

### Developer
- Added `scripts/ui-audit.ts` (Playwright screenshots and overflow/clipping checks) and `scripts/stage5/seedShowcaseData.ts`.
- Showcase screenshots, mockups and demo GIF regenerated.

## [2.3.0] — December 2026

### Fixed
- Status bar, navigation bar and keyboard no longer overlap content on Android 15 (targetSdk 35 edge-to-edge). Insets are applied natively and exposed to CSS as `--ss-inset-*`; bar icon contrast follows the app theme.
- Expense rows no longer nest a `<button>` inside another button; borrower card accessible name matches its visible label (0 axe-core violations across 24 views).

### Changed
- Settings is now a full-screen page with a single scroll container instead of a draggable sheet. Bottom sheets only drag-to-dismiss from their handle.
- Removed horizontal swipe gestures on rows in favour of a 3-dot menu (Edit / Delete).
- Removed XP, levels, rewards and confetti. The daily logging streak stays.
- Switched icons from Phosphor to bundled Material Symbols; removed emojis and filler copy; enforced a 5-step type scale (12/13/16/22/32 px). `npm run lint` now includes `check-no-fluff.ts`.

### Performance
- Removed backdrop blurs, glow shadows, animated background blobs and page transitions.
- Added an SWR-style query cache, coalesced data-change reloads, 50-row pagination, lazy-loaded sheets and charts.
- Largest JS chunk down 55% (956 KB → 429 KB); longest tab-switch task at 6x CPU throttle down from 1,948 ms to 293 ms.

### Added
- Import of legacy v1 and older v2 backups with a preview step (record counts, date range, duplicates, per-month and per-borrower totals) and a single atomic merge.

## [2.2.10] — December 2026

### Security
- `FileProvider` is limited to five private subdirectories (`receipts`, `backups`, `statements`, `shares`, `share_cache`). All `external-path` and wildcard entries removed.
- Log and backup shares go through private app storage instead of `Documents`.

## [2.2.9] — December 2026

### Fixed
- `runInTransaction` now tells a transaction that was already committed apart from one that was lost when the native SQLite plugin reports "No transaction active", and surfaces real commit errors (`SQLITE_FULL`, `SQLITE_BUSY`).
- Account transfers no longer swallow errors mid-transaction or update in-memory balances before commit.

### Added
- Native-path transaction tests using a `sql.js`-backed mock of `@capacitor-community/sqlite` (see `docs/NATIVE_TX_AUDIT.md`).

## [2.2.8] — December 2026

### Fixed
- Bill splits were silently not saved on web: a store flush inside the transaction ended it early and the commit error was swallowed. Commits are now strict and flushes happen after commit.
- Confirm dialogs render in a portal above bottom sheets, so they are never hidden or unclickable. Escape and hardware back close the dialog first.

## [2.2.7] — December 2026

### Fixed
- Exported diagnostic logs report the real app version instead of a hardcoded one.

### Performance
- Expense list only mounts split badges for expenses that are actually split.

## [2.2.6] — December 2026

### Fixed
- Closing a bottom sheet while switching themes could leave an invisible backdrop blocking taps.

### Changed
- CI also runs the literal-color and type-scale checks, JVM unit tests and Android lint.

## [2.2.5] — December 2026

### Fixed
- Bottom sheets stack above the bottom navigation bar.
- Chart axis labels and the `₹` input prefix meet WCAG AA contrast.
- Pinch-zoom is no longer disabled; form inputs are at least 16 px to avoid auto-zoom.
- Button and card accessible names start with their visible text.

## [2.2.4] — December 2026

### Fixed
- Recording a partial loan repayment failed on native SQLite because a change event fired inside the transaction.
- Fixes across SMS queue dedup, WhatsApp phone normalisation, receipt EXIF rotation, backup round-trips, PDF export and back-button handling.

## [2.2.3] — November 2026

### Added
- Local rolling error log (3 × 500 KB) with PII redaction, plus Export and Clear in Settings.
- Error boundary with Try Again and Restore from Last Backup.
- `PRAGMA quick_check` at startup and automatic snapshots before each migration.
- Auto-backup on open (keeps the latest 5) and a low-storage warning below 200 MB.
- Receipt compression (max 1600 px, JPEG 80) and orphaned-receipt cleanup.
- `FLAG_SECURE` privacy mode; Android backup rules exclude the database, receipts and preferences.

## [2.2.2] — November 2026

### Added
- Atomic database migrations with rollback and recovery from an interrupted migration.
- Upgrade path tested from v2.0.1 with no data loss (records and receipt file hashes compared).
- Layout checked on small and large phones, tablets and foldables at font scales 1.0–1.5, plus `en-IN`, `hi-IN` and RTL locales.

## [2.2.1] — November 2026

### Changed
- Restored labels, empty-state prompts and permission explanations that an earlier copy cut had removed.
- Replaced `lucide-react` with Phosphor icons; all touch targets are at least 44 × 44.

## [2.2.0] — November 2026

### Changed
- Design reset: two themes (Light, Dark) with a neutral palette, one accent hue, muted category colours and no hardcoded colour literals.
- Geist variable font with tabular figures; central icon registry.
- Older theme settings are migrated automatically.

## [2.1.0] — November 2026

### Added
- Chroma guard (`scripts/check-chroma.ts`) and theme-matrix contrast tests.
- Route code-splitting, locale resource stripping and removal of unused transitive permissions to shrink the APK.

## [2.0.0] — November 2026

Rewrite as a native Android app (Capacitor) with offline storage.

### Added
- SQLite storage (WAL mode) with relational integrity and a `sql.js` fallback for the browser.
- Bank and UPI SMS parsing for 14 Indian banks and wallets, with OTP and promo rejection.
- Receipt OCR with bundled Google ML Kit (on-device).
- Voice expense entry in English, Hindi and Hinglish.
- Peer lending with partial repayments, reliability score and SMS / WhatsApp reminders.
- Deduplicated receipt storage, Home Screen widget and notification quick-add.
- `android.permission.INTERNET` removed from the manifest.
- Migration from v1 data (see `docs/MIGRATING_FROM_V1.md`).

## [1.0.0]

Original progressive web app (v1).
