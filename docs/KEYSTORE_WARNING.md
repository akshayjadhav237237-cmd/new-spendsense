# CRITICAL: Release Keystore Management & Backup Warning

> [!CAUTION]
> **DO NOT LOSE OR DELETE THE RELEASE KEYSTORE (`spendsense-release.jks`).**  
> In the Android ecosystem, applications are uniquely identified by the combination of their Application ID (`com.sovane.app`) and their **signing key fingerprint**.  
> If this keystore or its passwords are lost, **you can never update a signed APK that people installed outside Play**. They would be forced to uninstall the existing app—permanently destroying their local SQLite database, settings, and receipts—before they can install a newly signed APK.

> [!NOTE]
> **On Google Play this key is the upload key.** With Play App Signing, Google holds the key that signs what users install and can reset a lost upload key. Back it up anyway. The file and alias keep the old name `spendsense`; that is only a label. The new app ID `com.sovane.app` can't update the old `com.spendsense.app`, even with the same key.

---

## 1. Keystore Details

- **File**: `spendsense-release.jks` *(stored outside the Git repository; path configured in `android/keystore.properties`)*
- **Key Algorithm**: RSA 4096-bit
- **Certificate Validity**: 10,000 days (expires ~April 2054)
- **Certificate Subject**: `CN=Sovane Release, OU=Engineering, O=Sovane, L=Bengaluru, ST=Karnataka, C=IN`
- **Key Alias**: `spendsense`
- **Configuration File**: `android/keystore.properties` *(Excluded from version control via `.gitignore`)*

---

## 2. Mandatory Dual-Location Backup Protocol

As required for production release governance, this keystore **MUST** be backed up immediately to at least two secure, isolated offline/offsite locations:

1. **Encrypted Cold Storage Backup (Primary)**:
   - Copy `spendsense-release.jks` and `keystore.properties` to an encrypted, write-protected USB drive or hardware vault.
   - Label: `Sovane Release Signing Key 2026 (DO NOT OVERWRITE)`.

2. **Secure Key Vault / Password Manager (Secondary)**:
   - Base64 encode the `.jks` file or attach it as a secure file attachment inside an encrypted password vault (e.g., 1Password, Bitwarden, or KeePassXC).
   - Document the alias `spendsense`, store password, and key password in the secure vault entry.

---

## 3. Build & CI/CD Integration

CI never sees this keystore. Its release check makes a throwaway key, uses it once and deletes it.

In `android/app/build.gradle`, the release build type reads credentials from `android/keystore.properties`:

```groovy
def keystorePropertiesFile = rootProject.file('keystore.properties')
def keystoreProperties = new Properties()
if (keystorePropertiesFile.exists()) {
    keystoreProperties.load(new FileInputStream(keystorePropertiesFile))
}

android {
    signingConfigs {
        release {
            if (keystoreProperties.containsKey('storeFile')) {
                storeFile file(keystoreProperties['storeFile'])
                storePassword keystoreProperties['storePassword']
                keyAlias keystoreProperties['keyAlias']
                keyPassword keystoreProperties['keyPassword']
            }
        }
    }
    buildTypes {
        release {
            signingConfig signingConfigs.release
            ...
        }
    }
}
```

Never commit `spendsense-release.jks`, `keystore.properties`, or signing credentials into any public or shared Git repository.
