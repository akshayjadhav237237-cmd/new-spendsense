# CRITICAL: Release Keystore Management & Backup Warning

> [!CAUTION]
> **DO NOT LOSE OR DELETE THE RELEASE KEYSTORE (`spendsense-release.jks`).**  
> In the Android ecosystem, applications are uniquely identified by the combination of their Application ID (`com.spendsense.app`) and their **signing key fingerprint**.  
> If this keystore or its passwords are lost, **YOU CAN NEVER UPDATE SPENDSENSE OVER AN EXISTING INSTALL**. Users would be forced to uninstall the existing app—permanently destroying their local SQLite database, settings, and receipts—before they can install a newly signed APK.

---

## 1. Keystore Details

- **File**: `spendsense-release.jks` *(stored outside the Git repository; path configured in `android/keystore.properties`)*
- **Key Algorithm**: RSA 4096-bit
- **Certificate Validity**: 10,000 days (expires ~April 2054)
- **Certificate Subject**: `CN=SpendSense Release, OU=Engineering, O=SpendSense, L=Bengaluru, ST=Karnataka, C=IN`
- **Key Alias**: `spendsense`
- **Configuration File**: `android/keystore.properties` *(Excluded from version control via `.gitignore`)*

---

## 2. Mandatory Dual-Location Backup Protocol

As required for production release governance, this keystore **MUST** be backed up immediately to at least two secure, isolated offline/offsite locations:

1. **Encrypted Cold Storage Backup (Primary)**:
   - Copy `spendsense-release.jks` and `keystore.properties` to an encrypted, write-protected USB drive or hardware vault.
   - Label: `SpendSense Release Signing Key 2026 (DO NOT OVERWRITE)`.

2. **Secure Key Vault / Password Manager (Secondary)**:
   - Base64 encode the `.jks` file or attach it as a secure file attachment inside an encrypted password vault (e.g., 1Password, Bitwarden, or KeePassXC).
   - Document the alias `spendsense`, store password, and key password in the secure vault entry.

---

## 3. Build & CI/CD Integration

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
