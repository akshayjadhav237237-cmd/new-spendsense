# SpendSense v2 — Installation & Setup Guide

This guide covers installing, sideloading, and configuring **SpendSense v2** on Android devices.

---

## Table of Contents

1. [Why SpendSense is Sideloaded (The SMS & Offline Policy)](#1-why-spendsense-is-sideloaded-the-sms--offline-policy)
2. [Prerequisites & System Requirements](#2-prerequisites--system-requirements)
3. [Method 1: Direct APK Sideloading (Recommended for Users)](#3-method-1-direct-apk-sideloading-recommended-for-users)
4. [Method 2: Command-Line Installation via ADB (Developers & Power Users)](#4-method-2-command-line-installation-via-adb-developers--power-users)
5. [First-Run Walkthrough & Permission Setup](#5-first-run-walkthrough--permission-setup)
6. [Zero-Permission Operation (Graceful Degradation)](#6-zero-permission-operation-graceful-degradation)
7. [Troubleshooting & FAQ](#7-troubleshooting--faq)

---

## 1. Why SpendSense is Sideloaded (The SMS & Offline Policy)

Google Play Store policies strictly regulate the `READ_SMS` and `RECEIVE_SMS` permission group:
- Google Play restricts access to SMS permissions **exclusively to applications registered as the user's default SMS handler** (such as Google Messages or Samsung Messages).
- SpendSense is an offline-first **personal finance tracker**, not a general SMS messaging client. Under Play Store rules, personal finance apps cannot request `READ_SMS`, forcing them to abandon automatic bank SMS parsing or rely on cloud aggregators that compromise privacy.

To preserve **local bank SMS parsing across 14 Indian banks** without ever accessing the internet, SpendSense v2 is distributed directly via **APK sideloading and GitHub Releases**.

> [!IMPORTANT]
> **Complete Network Isolation Guarantee**:  
> SpendSense removes the `android.permission.INTERNET` permission in its manifest (`tools:node="remove"`). Even with SMS access granted, the Android OS kernel physically blocks SpendSense from connecting to the internet. Your SMS messages, OTPs, and financial data cannot leave your phone.

---

## 2. Prerequisites & System Requirements

- **Operating System**: Android 6.0 (Marshmallow / API Level 23) or higher (`minSdk 23`, `targetSdk 35`).
  - *Recommended*: Android 14 or 15 (API Level 34/35) for edge-to-edge rendering and optimized background scheduling.
- **Architecture**:
  - `arm64-v8a` (Modern 64-bit Android smartphones — Recommended)
  - `armeabi-v7a` (Older 32-bit Android smartphones)
  - `universal` (Compatible with all supported Android CPU architectures)
- **Free Storage**: 80 MB for installation, plus 50–100 MB for local SQLite records and receipt photo storage.

---

## 3. Method 1: Direct APK Sideloading (Recommended for Users)

Follow these steps to download and install SpendSense directly onto your Android device.

### Step 1: Download the Release APK
1. Visit the [SpendSense GitHub Releases](https://github.com/akshayjadhav237237-cmd/new-spendsense/releases) page on your Android phone's browser (e.g., Chrome or Firefox).
2. Download the latest release asset:
   - For most modern phones: `spendsense-2.4.0-arm64-v8a.apk`
   - For legacy 32-bit ARM phones: `spendsense-2.4.0-armeabi-v7a.apk`
   - If unsure of your device architecture: `spendsense-2.4.0-universal.apk`

### Step 2: Allow Installation of Unknown Apps
Android requires you to grant permission to the app downloading the APK (e.g., Chrome or your File Manager):

1. Once the download finishes, tap on the completed download notification or locate the file in your **Files** app.
2. If prompted with *"For your security, your phone is not allowed to install unknown apps from this source"*:
   - Tap **Settings** in the dialog.
   - Toggle **Allow from this source** to **ON**.
   - Press the Back button to return to the installer.
3. *Alternative manual path in Android Settings*:
   - Open **Settings** &rarr; **Apps** &rarr; **Special app access** &rarr; **Install unknown apps**.
   - Select your browser (e.g., **Chrome**) or file manager.
   - Toggle **Allow from this source**.

### Step 3: Complete Installation & Play Protect Prompt
1. Tap **Install** when prompted.
2. If Google Play Protect shows a dialog stating *"Unrecognized app"* or *"Blocked by Play Protect"*:
   - Tap **More details**.
   - Tap **Install anyway**.
   - *Explanation*: This prompt appears for all self-signed APKs that are distributed outside the Google Play Store. SpendSense's source code is 100% open, and the APK has no internet access capability.
3. Once installation completes, tap **Open**.

---

## 4. Method 2: Command-Line Installation via ADB (Developers & Power Users)

For developers, automated testing, or users with Android Debug Bridge (ADB) configured on a PC.

### Step 1: Connect Your Android Device
1. Enable **Developer Options** on your Android device:
   - Go to **Settings** &rarr; **About phone**.
   - Tap **Build number** 7 times until you see *"You are now a developer!"*.
2. Enable **USB Debugging**:
   - Go to **Settings** &rarr; **System** &rarr; **Developer options**.
   - Toggle **USB debugging** to **ON**.
3. Connect your phone to your PC via a USB cable.
4. Authorize the PC when the *"Allow USB debugging?"* prompt appears on the phone screen.

### Step 2: Verify Device Connection
Open your command terminal (PowerShell or Bash) and run:

```bash
adb devices
```

You should see your device listed:
```
List of devices attached
RF8M10XXXXX    device
```

### Step 3: Install the APK
Navigate to the directory containing the built or downloaded APK:

```powershell
# For the universal APK:
adb install -r release/spendsense-2.4.0-universal.apk

# Or for the optimized ARM64 APK:
adb install -r release/spendsense-2.4.0-arm64-v8a.apk
```

The `-r` flag reinstalls the application while preserving existing local user data and SQLite databases.

### Step 4: Launch the App via ADB
```bash
adb shell am start -n com.spendsense.app/.MainActivity
```

---

## 5. First-Run Walkthrough & Permission Setup

SpendSense follows an **explain-first permission philosophy**. When you launch the app for the first time, no system permission dialogs will interrupt you. Instead, you can explore the dashboard immediately.

Permissions are requested **contextually** only when you trigger a native feature.

```mermaid
flowchart TD
    A[User Triggers Native Feature<br/>e.g., Scan SMS or Snap Receipt] --> B{Permission Already Granted?}
    B -->|Yes| C[Execute Native Feature]
    B -->|No| D[Show SpendSense Rationale Modal<br/>Explains Why, Benefits & Offline Guarantee]
    D --> E{User Decision}
    E -->|Not Now| F[Graceful Degradation Fallback<br/>Manual Input / Gallery / In-App Alert]
    E -->|Allow| G[Show Android System Dialog]
    G --> H{System Response}
    H -->|Granted| C
    H -->|Denied| F
    H -->|Don't Ask Again| I[Show Settings Deep-Link Option]
```

### 1. SMS Auto-Read Permission (`READ_SMS` & `RECEIVE_SMS`)
- **When requested**: Tapping **Scan SMS Inbox** in the SMS Inbox tab, or enabling **Auto-detect SMS** in Settings.
- **Rationale Modal**: Informs you that SpendSense only analyzes financial transaction alerts from 14 recognized Indian banks.
- **Safety**: Emphasizes that OTPs are ignored, personal texts are disregarded, and zero data leaves the device.

### 2. Camera Permission (`CAMERA`)
- **When requested**: Tapping the **Camera** button in the expense form or the **Scan Receipt** OCR tool.
- **Rationale Modal**: Informs you that the camera is used strictly to take receipt snapshots.
- **Offline Processing**: Highlights that OCR text extraction is performed entirely by the on-device ML Kit model without uploading photos.

### 3. Microphone Permission (`RECORD_AUDIO`)
- **When requested**: Tapping the floating microphone icon to log expenses using voice.
- **Rationale Modal**: Explains that speech-to-text recognition is performed locally using the Android speech service offline pack.

### 4. Notifications Permission (`POST_NOTIFICATIONS`)
- **When requested**: Enabling daily spending recap alerts, loan due-date reminders, or the Quick-Add notification shade bar (Android 13+).
- **Rationale Modal**: Explains that notifications are delivered locally by Android `WorkManager` and never use cloud push gateways like Firebase Cloud Messaging (FCM).

---

## 6. Zero-Permission Operation (Graceful Degradation)

SpendSense v2 is engineered so that **every core capability remains 100% operational even if you deny all Android permissions**.

| Feature | If Permission Denied | SpendSense Fallback Flow |
|---|---|---|
| **Expense Logging** | Deny `READ_SMS` | Use the quick manual expense form (`+` FAB button) or the Home Screen AppWidget. |
| **Receipt Tracking** | Deny `CAMERA` | Tap **Pick from Gallery** to choose an existing image, or record expenses without an attached photo. |
| **Voice Logging** | Deny `RECORD_AUDIO` | Use the standard keyboard input or the local Chat query view. |
| **Loan Reminders** | No permission needed | Tap **Remind**: SpendSense opens your SMS app or WhatsApp with the message written, or copies it. You press send. |
| **Due Date Alerts** | Deny `POST_NOTIFICATIONS` | SpendSense switches to **Quiet Mode**: overdue reminders and budget warnings appear as subtle in-app banners when you open the app. |

---

## 7. Troubleshooting & FAQ

### Q: Why does Android say "App not installed" when installing the APK?
- **Cause 1**: An older development build with an incompatible signing key is already installed. Uninstall the previous version before installing the new release (ensure you have exported your data first if upgrading from v1).
- **Cause 2**: Architecture mismatch. If you downloaded an `arm64-v8a` APK on a 32-bit device, download `spendsense-2.4.0-universal.apk` instead.
- **Cause 3**: Insufficient storage. Ensure at least 150 MB of free internal storage is available.

### Q: How do I re-enable a permission if I selected "Don't ask again"?
1. Open Android **Settings** &rarr; **Apps** &rarr; **SpendSense**.
2. Tap **Permissions**.
3. Select the desired permission (e.g., **SMS**, **Camera**, or **Microphone**) and set it to **Allow**.
4. In SpendSense, the app immediately detects the permission update and enables the feature.

### Q: Will updating the app erase my financial records?
- **No.** Android retains private app databases and file storage during updates as long as the application package name (`com.spendsense.app`) and signing key match.
- As a best practice, create a backup snapshot before upgrading: navigate to **Settings** &rarr; **Data Management** &rarr; **Export Backup JSON**.

### Q: Does SpendSense contain any tracking or ads?
- **Zero.** SpendSense has no advertising frameworks, no tracking SDKs, and no telemetry. You can verify this by inspecting the source code or checking that the `android.permission.INTERNET` permission is absent from the APK.
