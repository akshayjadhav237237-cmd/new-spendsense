import fs from 'fs';
import path from 'path';
import assert from 'node:assert';

function walkFiles(dir: string, exts: string[]): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

function main() {
  console.log('=== STAGE 3 (C5 & C8): STATIC BATTERY, WAKE & SECURITY AUDIT ===\n');

  const androidJavaDir = path.resolve('android/app/src/main/java');
  const nativeFiles = walkFiles(androidJavaDir, ['.kt', '.java']);
  assert(nativeFiles.length > 0, 'Expected Android Kotlin/Java source files');

  // 1. C5: WakeLock / FGS / Exact Alarm / Interval Checks
  const forbiddenBatteryApis = [
    { name: 'WakeLock', pattern: /\bWakeLock\b|PARTIAL_WAKE_LOCK|newWakeLock\s*\(/ },
    { name: 'ForegroundService', pattern: /\bstartForeground\s*\(|setForeground\s*\(|ForegroundInfo\b/ },
    { name: 'ExactAlarm', pattern: /\bsetExact\s*\(|setExactAndAllowWhileIdle\s*\(|setAlarmClock\s*\(/ },
  ];

  for (const file of nativeFiles) {
    const rawContent = fs.readFileSync(file, 'utf8');
    const content = rawContent
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    for (const check of forbiddenBatteryApis) {
      assert(
        !check.pattern.test(content),
        `[C5 FAIL] Forbidden battery/wake pattern (${check.name}) found in ${path.relative(process.cwd(), file)}`
      );
    }
  }

  // WorkManager cadence in BootReceiver.kt
  const bootReceiver = fs.readFileSync(
    path.resolve('android/app/src/main/java/com/spendsense/app/plugins/reminders/BootReceiver.kt'),
    'utf8'
  );
  const wmMatch = bootReceiver.match(/PeriodicWorkRequestBuilder<ReminderWorker>\(\s*(\d+)\s*,\s*TimeUnit\.(\w+)\s*\)/);
  assert(wmMatch, '[C5 FAIL] Expected PeriodicWorkRequestBuilder<ReminderWorker> in BootReceiver.kt');
  const intervalValue = Number(wmMatch![1]);
  const intervalUnit = wmMatch![2];
  const intervalMinutes =
    intervalUnit === 'HOURS' ? intervalValue * 60 : intervalUnit === 'DAYS' ? intervalValue * 1440 : intervalValue;
  assert(intervalMinutes >= 15, `[C5 FAIL] WorkManager interval ${intervalMinutes}m must be >= 15m`);
  console.log(`[PASS] C5 WorkManager interval verified: ${intervalValue} ${intervalUnit} (${intervalMinutes}m >= 15m), 0 WakeLocks, 0 ForegroundService, 0 ExactAlarms`);

  // Widget updatePeriodMillis in widget_info.xml
  const widgetXml = fs.readFileSync(path.resolve('android/app/src/main/res/xml/widget_info.xml'), 'utf8');
  const periodMatch = widgetXml.match(/android:updatePeriodMillis="(\d+)"/);
  assert(periodMatch, '[C5 FAIL] widget_info.xml must specify updatePeriodMillis');
  const widgetMs = Number(periodMatch![1]);
  assert(widgetMs >= 1_800_000, `[C5 FAIL] widget updatePeriodMillis=${widgetMs} must be >= 1,800,000ms (30 min)`);
  console.log(`[PASS] C5 Widget updatePeriodMillis verified: ${widgetMs}ms (${widgetMs / 60000} min >= 30 min) + event-driven refresh`);

  // 2. C8: Manifest, Backup Rules, Exported Components, FLAG_SECURE
  const manifest = fs.readFileSync(path.resolve('android/app/src/main/AndroidManifest.xml'), 'utf8');
  assert(/android:usesCleartextTraffic="false"/.test(manifest), '[C8 FAIL] usesCleartextTraffic must be false');
  assert(/android.permission.INTERNET"[\s\S]{0,80}tools:node="remove"/.test(manifest) || !/<uses-permission[^>]*INTERNET"/.test(manifest),
    '[C8 FAIL] INTERNET permission must be removed/absent');
  const activeManifestLines = manifest
    .split('\n')
    .filter((line) => !line.includes('tools:node="remove"'))
    .join('\n');
  assert(!/FOREGROUND_SERVICE|SCHEDULE_EXACT_ALARM|WAKE_LOCK/.test(activeManifestLines),
    '[C8 FAIL] Manifest must not request FOREGROUND_SERVICE, SCHEDULE_EXACT_ALARM, or WAKE_LOCK');
  assert(/android:allowBackup="true"/.test(manifest) && /android:fullBackupContent="@xml\/backup_rules"/.test(manifest) && /android:dataExtractionRules="@xml\/data_extraction_rules"/.test(manifest),
    '[C8 FAIL] Manifest allowBackup must pair with backup_rules & data_extraction_rules');

  const backupRules = fs.readFileSync(path.resolve('android/app/src/main/res/xml/backup_rules.xml'), 'utf8');
  const dataExtractionRules = fs.readFileSync(path.resolve('android/app/src/main/res/xml/data_extraction_rules.xml'), 'utf8');
  for (const requiredExclude of ['spendsense_v2', 'receipts', 'logs', 'SpendSensePrefs.xml', 'SpendSensePrefs_de.xml']) {
    assert(backupRules.includes(requiredExclude), `[C8 FAIL] backup_rules.xml missing exclude for ${requiredExclude}`);
    assert(dataExtractionRules.includes(requiredExclude), `[C8 FAIL] data_extraction_rules.xml missing exclude for ${requiredExclude}`);
  }

  // Exported components strict allowlist check
  const exportedMatches = [...manifest.matchAll(/<(activity|receiver|service|provider)[^>]*android:name="([^"]+)"[^>]*android:exported="([^"]+)"/gs)];
  const allowedExported = new Set([
    '.MainActivity',
    'com.spendsense.app.MainActivity',
    'com.spendsense.app.plugins.sms.SmsReceiver',
    'com.spendsense.app.plugins.reminders.BootReceiver',
    'com.spendsense.app.plugins.quickadd.SpendSenseWidgetProvider',
  ]);
  for (const m of exportedMatches) {
    const [, tag, compName, exportedVal] = m;
    if (exportedVal === 'true') {
      assert(allowedExported.has(compName), `[C8 FAIL] Unexpected exported component ${tag} ${compName}`);
    }
  }
  assert(/SmsReceiver"[\s\S]{0,160}android:permission="android\.permission\.BROADCAST_SMS"/.test(manifest),
    '[C8 FAIL] SmsReceiver must require BROADCAST_SMS permission');
  console.log('[PASS] C8 Manifest allowBackup exclusions, exported components, and permission protections verified');

  // FLAG_SECURE native wiring check
  const privacyPlugin = fs.readFileSync(
    path.resolve('android/app/src/main/java/com/spendsense/app/plugins/privacy/PrivacyScreenPlugin.kt'),
    'utf8'
  );
  const mainActivity = fs.readFileSync(
    path.resolve('android/app/src/main/java/com/spendsense/app/MainActivity.java'),
    'utf8'
  );
  assert(
    privacyPlugin.includes('FLAG_SECURE') &&
      privacyPlugin.includes('flag_secure_enabled') &&
      mainActivity.includes('FLAG_SECURE') &&
      mainActivity.includes('setWindowSecure'),
    '[C8 FAIL] FLAG_SECURE native toggle and persistence incomplete'
  );
  console.log('[PASS] C8 FLAG_SECURE native plugin + MainActivity restore logic verified');

  // 3. C8: Release Bundle Scan (dist/assets/*.js)
  const distAssets = path.resolve('dist/assets');
  assert(fs.existsSync(distAssets), '[C8 FAIL] dist/assets does not exist; build first');
  const jsBundles = walkFiles(distAssets, ['.js']);
  assert(jsBundles.length > 0, '[C8 FAIL] No compiled JS bundles in dist/assets');

  let scannedBytes = 0;
  for (const bundlePath of jsBundles) {
    const code = fs.readFileSync(bundlePath, 'utf8');
    scannedBytes += code.length;
    assert(!code.includes('DevSeedButton') && !code.includes('DevSeeder'),
      `[C8 FAIL] Debug seeder symbol leaked into release bundle: ${path.basename(bundlePath)}`);

    // Check console/log strings inside release bundle for raw phone numbers or SMS bank debit strings
    const suspiciousLogMatches = code.match(/(?:console\.(?:log|warn|error|info)|logError|logWarn|logInfo)\([^)]{0,180}(?:\+91\s*[6-9]\d{9}|debited\s+(?:by\s+)?(?:Rs|INR|₹)\s*\d+)/g);
    assert(
      !suspiciousLogMatches || suspiciousLogMatches.length === 0,
      `[C8 FAIL] Potential PII literal inside log call in ${path.basename(bundlePath)}: ${suspiciousLogMatches?.slice(0, 2).join(', ')}`
    );
  }
  console.log(`[PASS] C8 Release bundle static scan passed across ${jsBundles.length} JS chunks (${(scannedBytes / 1024).toFixed(1)} KB): zero debug seeder, zero unredacted phone/SMS log literals`);
  console.log('\n✅ STAGE 3 STATIC BATTERY & SECURITY AUDIT: ALL CHECKS PASSED!');
}

main();
