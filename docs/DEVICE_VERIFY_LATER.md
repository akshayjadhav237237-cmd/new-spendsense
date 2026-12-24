# SpendSense 2.13.0 device verification

Use a Play internal-test install on a phone with synthetic financial data. Include one 64-bit 16 KB device and an API 23?29 phone for legacy Downloads. Record build, Android version, phone, result and reproduction notes. Redact bank details and message content from any shared evidence.

- Upgrade from 2.12.0 with existing expenses, split shares, receipts, subscriptions and reminders. Confirm totals and attachments. Interrupt a save, restore and migration, then reopen and reconcile. Try the app's manual backup and restore across reinstall.
- Exercise SMS disclosure, allow and deny, a real incoming test broadcast, reboot, app update and a rescan after restore. Confirm one transaction per alert and that manual paste still works without SMS access. Record the reviewer demo listed in the Play guide.
- Check camera and system Photo Picker, real ML Kit OCR in airplane mode, denial, picker cancellation and Downloads on API 29. Confirm receipt storage and export behavior.
- Test voice in English and Hindi after disclosure, with and without network. Record device speech provider and its data handling. Check cancellation, language switch and permission denial.
- Check permission and notification behavior, reminder tap to prefilled SMS or WhatsApp, boot rescheduling, widget shortcuts and back navigation. With TalkBack and increased font size, verify focus order, masking, keyboard overlap, reduced motion, touch targets and haptics. Capture sanitized release logcat during native flows.
- Exercise licensed Play test purchases with success, deferred payment, cancellation, restore, refund, offline relaunch, reinstall and account change. Verify localized price, acknowledgement in Play Console and automatic backup resumption after restore. Free workflows and manual backup should remain accessible.
- After seven consecutive logged days, allow Play to make an in-app review available on a clean Home screen. Check navigation away, a modal left open and offline behavior. Play controls review visibility.
- Install and cold boot on a 16 KB phone. Verify OCR and SQLite with R8 enabled. Check battery activity after reboot and over a day with SMS, notifications and widgets configured.
