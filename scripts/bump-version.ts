import * as fs from 'fs';
import * as path from 'path';

/**
 * SpendSense v2 — Version Bump Script
 * Usage:
 *   npx tsx scripts/bump-version.ts [patch|minor|major]
 *
 * Increments versionCode in android/app/build.gradle and updates versionName.
 */

const gradlePath = path.resolve(process.cwd(), 'android/app/build.gradle');
const pkgPath = path.resolve(process.cwd(), 'package.json');

const bumpType = (process.argv[2] || 'patch').toLowerCase();

if (!fs.existsSync(gradlePath)) {
  console.error(`Error: ${gradlePath} not found!`);
  process.exit(1);
}

let gradleContent = fs.readFileSync(gradlePath, 'utf-8');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));

// Extract current versionCode and versionName
const vcMatch = gradleContent.match(/versionCode\s+(\d+)/);
const vnMatch = gradleContent.match(/versionName\s+"([^"]+)"/);

if (!vcMatch || !vnMatch) {
  console.error('Error: Could not locate versionCode or versionName in build.gradle');
  process.exit(1);
}

const currentVersionCode = parseInt(vcMatch[1], 10);
const currentVersionName = vnMatch[1];
const newVersionCode = currentVersionCode + 1;

// Parse semver
const parts = currentVersionName.split('.').map(Number);
let [major, minor, patch] = parts;
if (bumpType === 'major') {
  major += 1;
  minor = 0;
  patch = 0;
} else if (bumpType === 'minor') {
  minor += 1;
  patch = 0;
} else {
  patch += 1;
}

const newVersionName = `${major}.${minor}.${patch}`;

// Replace in build.gradle
gradleContent = gradleContent.replace(/versionCode\s+\d+/, `versionCode ${newVersionCode}`);
gradleContent = gradleContent.replace(/versionName\s+"[^"]+"/, `versionName "${newVersionName}"`);
fs.writeFileSync(gradlePath, gradleContent, 'utf-8');

// Update package.json
pkg.version = newVersionName;
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf-8');

// Update src/core/version.ts if present
const versionTsPath = path.resolve(process.cwd(), 'src/core/version.ts');
if (fs.existsSync(versionTsPath)) {
  const versionTs = `/**\n * SpendSense v2 - Canonical App Version Metadata (synced by scripts/bump-version.ts)\n */\nexport const APP_VERSION = '${newVersionName}';\nexport const APP_VERSION_CODE = ${newVersionCode};\n`;
  fs.writeFileSync(versionTsPath, versionTs, 'utf-8');
}

console.log('======================================================');
console.log(`SpendSense Version Successfully Bumped!`);
console.log(`Version Name : ${currentVersionName} -> ${newVersionName}`);
console.log(`Version Code : ${currentVersionCode} -> ${newVersionCode}`);
console.log('======================================================');
