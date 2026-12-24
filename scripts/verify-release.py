"""Run after bundleRelease. Check every ELF load segment and merged release permissions."""
from pathlib import Path
import struct
import xml.etree.ElementTree as ET
from zipfile import ZipFile

build = Path("android/app/build")
bundle = build / "outputs/bundle/release/app-release.aab"
manifest = build / "intermediates/merged_manifest/release/processReleaseMainManifest/AndroidManifest.xml"
android = "{http://schemas.android.com/apk/res/android}"
doc = ET.parse(manifest)
permissions = {p.attrib[android + "name"] for p in doc.findall("uses-permission")}
print("Permissions:", *sorted(permissions))
for name in "INTERNET SEND_SMS READ_CONTACTS READ_PHONE_STATE FOREGROUND_SERVICE USE_BIOMETRIC USE_FINGERPRINT SCHEDULE_EXACT_ALARM USE_EXACT_ALARM READ_MEDIA_IMAGES READ_MEDIA_VIDEO".split():
    assert "android.permission." + name not in permissions, name
assert {"com.android.vending.BILLING", "android.permission.READ_SMS", "android.permission.RECEIVE_SMS"} <= permissions
assert doc.find("uses-sdk").get(android + "targetSdkVersion") == "36"
app = doc.find("application")
assert app.get(android + "debuggable", "false") == "false"
assert app.get(android + "usesCleartextTraffic") == "false"
assert app.get(android + "allowBackup") == "false"
for name in ("SpendSenseWidgetProvider", "BootReceiver", "QuickAddNotificationReceiver", "SmsReceiver"):
    receiver, = [r for r in app.findall("receiver") if r.get(android + "name").endswith("." + name)]
    if name == "SmsReceiver":
        assert receiver.get(android + "permission") == "android.permission.BROADCAST_SMS"
    else:
        assert receiver.get(android + "exported") == "false"

with ZipFile(bundle) as archive:
    libs = [p for p in archive.namelist() if p.endswith(".so")]
    assert libs
    assert archive.read("base/assets/public/index.html") == Path("dist/index.html").read_bytes()
    for name in libs:
        data = archive.read(name)
        assert data[:4] == b"\x7fELF" and data[5] == 1
        wide = data[4] == 2
        def number(pos, fmt="I"):
            return struct.unpack_from("<" + fmt, data, pos)[0]
        offset = number(32, "Q") if wide else number(28)
        step, count = struct.unpack_from("<HH", data, 54 if wide else 42)
        loads = []
        for pos in range(offset, offset + step * count, step):
            if number(pos) == 1:
                align = number(pos + 48, "Q") if wide else number(pos + 28)
                file_off = number(pos + 8, "Q") if wide else number(pos + 4)
                address = number(pos + 16, "Q") if wide else number(pos + 8)
                if wide:
                    assert align >= 16384 and (address - file_off) % 16384 == 0, (name, align)
                loads.append(align)
        print(name, min(loads))
print("Verified", len(libs), "ELFs (16 KB required on 64-bit), manifest and web entry.", bundle.stat().st_size, "bytes")
