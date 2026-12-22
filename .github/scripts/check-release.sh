#!/usr/bin/env bash
# Checks a finished release build. Used by the "Release check" job in ci.yml.
#
#   check-release.sh manifest <merged AndroidManifest.xml>
#   check-release.sh apk <file.apk>        permissions in the packaged APK
#   check-release.sh pages <file.aab>      16 KB alignment of 64-bit libraries
#   check-release.sh sizes <file.aab> <file.apk>
#
# Results also go to the GitHub job summary when there is one.
set -euo pipefail

FORBIDDEN=(
  android.permission.INTERNET
  android.permission.ACCESS_NETWORK_STATE
  android.permission.SEND_SMS
  android.permission.READ_CONTACTS
  android.permission.READ_PHONE_STATE
  android.permission.FOREGROUND_SERVICE
  android.permission.SCHEDULE_EXACT_ALARM
  android.permission.USE_EXACT_ALARM
  com.google.android.gms.permission.AD_ID
)
PAGE_16K=16384

say() { printf '%s\n' "$*" | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"; }
die() { echo "::error::$*"; exit 1; }
need_file() { [ -s "${1:-}" ] || die "File missing or empty: ${1:-<none>}"; }

# Lists the permissions in $1 (one per line) and fails on a forbidden one.
report_permissions() {
  local title=$1 permissions=$2 bad=0 p
  [ -n "$permissions" ] || die "No permissions found in $title. The check can't have worked."
  say "### Permissions: $title"
  say ""
  while IFS= read -r p; do say "- \`$p\`"; done <<<"$permissions"
  say ""
  for p in "${FORBIDDEN[@]}"; do
    if grep -qxF "$p" <<<"$permissions"; then
      echo "::error::$p must not be in the release build ($title)"
      bad=1
    fi
  done
  return "$bad"
}

check_manifest() {
  need_file "${1:-}"
  local permissions
  permissions=$(python3 - "$1" <<'PY'
import sys
import xml.etree.ElementTree as ET

ANDROID = "{http://schemas.android.com/apk/res/android}"
root = ET.parse(sys.argv[1]).getroot()
app = root.find("application")
if app is None:
    sys.exit("::error::No <application> in the merged manifest")
if app.get(ANDROID + "debuggable") == "true":
    sys.exit("::error::The release build is debuggable")
if app.get(ANDROID + "allowBackup") != "false":
    sys.exit("::error::allowBackup must be false in the release build")
names = {
    e.get(ANDROID + "name")
    for e in root
    if e.tag in ("uses-permission", "uses-permission-sdk-23", "uses-permission-sdk-m")
}
print("\n".join(sorted(names)))
PY
  )
  report_permissions "merged release manifest" "$permissions"
}

check_apk() {
  need_file "${1:-}"
  local sdk aapt permissions
  sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
  [ -n "$sdk" ] || die "ANDROID_HOME is not set"
  aapt=$(find "$sdk/build-tools" -maxdepth 2 -name aapt2 | sort -V | tail -n 1)
  [ -n "$aapt" ] || die "aapt2 not found in $sdk/build-tools"
  permissions=$("$aapt" dump permissions "$1" |
    sed -n "s/^uses-permission[^:]*: name='\([^']*\)'.*/\1/p" | sort -u)
  report_permissions "packaged release APK" "$permissions"
}

check_pages() {
  need_file "${1:-}"
  local dir abi so aligns a bad=0 result
  dir=$(mktemp -d)
  unzip -q "$1" 'base/lib/*' -d "$dir" || die "No native libraries in $1"
  say "### 16 KB page alignment"
  say ""
  say "| Library | LOAD alignment | Result |"
  say "|---|---|---|"
  for abi in arm64-v8a x86_64; do
    compgen -G "$dir/base/lib/$abi/*.so" >/dev/null || die "No $abi libraries in the bundle"
    for so in "$dir/base/lib/$abi"/*.so; do
      aligns=$(readelf -lW "$so" | awk '$1 == "LOAD" { print $NF }' | sort -u)
      [ -n "$aligns" ] || die "No LOAD segments read from $abi/$(basename "$so")"
      result=OK
      for a in $aligns; do
        if (( a < PAGE_16K )); then result="NOT ALIGNED"; bad=1; fi
      done
      say "| $abi/$(basename "$so") | $(tr '\n' ' ' <<<"$aligns")| $result |"
    done
  done
  say ""
  rm -rf "$dir"
  [ "$bad" -eq 0 ] || die "A 64-bit library is not aligned to 16 KB pages"
}

check_sizes() {
  need_file "${1:-}"
  need_file "${2:-}"
  local dex
  dex=$(unzip -l "$2" | awk '$4 ~ /^classes[0-9]*\.dex$/ { n += $1 } END { print n + 0 }')
  [ "$dex" -gt 0 ] || die "No DEX files in $2"
  say "### Sizes"
  say ""
  say "| File | MB |"
  say "|---|---|"
  say "| Bundle (.aab) | $(mb "$(stat -c %s "$1")") |"
  say "| APK for all processor types | $(mb "$(stat -c %s "$2")") |"
  say "| DEX code after R8 | $(mb "$dex") |"
  say ""
  say "Phones download less than this, because Play splits the bundle for each one."
}
mb() { awk -v b="$1" 'BEGIN { printf "%.2f", b / 1000000 }'; }

case "${1:-}" in
  manifest) check_manifest "${2:-}" ;;
  apk) check_apk "${2:-}" ;;
  pages) check_pages "${2:-}" ;;
  sizes) check_sizes "${2:-}" "${3:-}" ;;
  *) echo "Usage: $0 manifest|apk|pages|sizes <file> [apk]" >&2; exit 2 ;;
esac
