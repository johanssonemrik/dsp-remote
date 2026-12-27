#!/bin/bash
# Builds DSPRemote.ipa on Linux, without a Mac or Xcode.
# Needs: clang, lld, llvm (any recent version) and python3 with Pillow.
# The result is unsigned; Sideloadly signs it with your Apple ID when it installs it.
set -euo pipefail
cd "$(dirname "$0")"
LD=$(command -v ld64.lld || command -v ld64.lld-18 || echo /usr/lib/llvm-18/bin/ld64.lld)
MIN=15.4; SDK=18.0; OUT=../out; W=$(mktemp -d); APP=$W/Payload/DSPRemote.app
trap 'rm -rf "$W"' EXIT

# Names of the system functions used, so the linker knows where iOS keeps them.
stub() { # file, install name, symbols, classes
  mkdir -p "$(dirname "$W/sdk/$1")"
  { echo '--- !tapi-tbd'; echo 'tbd-version: 4'; echo 'targets: [ arm64-ios ]'; echo "install-name: '$2'"
    echo 'exports:'; echo '  - targets: [ arm64-ios ]'; echo "    symbols: [ $3 ]"
    [ -n "${4:-}" ] && echo "    objc-classes: [ $4 ]"; echo '...'; } > "$W/sdk/$1"
}
fw() { stub "System/Library/Frameworks/$1.framework/$1.tbd" "/System/Library/Frameworks/$1.framework/$1" "$2"; }
stub usr/lib/libSystem.tbd /usr/lib/libSystem.B.dylib "dyld_stub_binder"
stub usr/lib/libobjc.tbd /usr/lib/libobjc.A.dylib "__objc_empty_cache, _objc_alloc_init, _objc_autorelease, _objc_autoreleasePoolPop, _objc_autoreleasePoolPush, _objc_getClass, _objc_msgSend, _objc_msgSendSuper2, _objc_release, _objc_retain" NSObject
fw CoreFoundation ___CFConstantStringClassReference
fw UIKit _UIApplicationMain
fw Foundation _NSLog
fw WebKit _WKErrorDomain
fw CoreBluetooth _CBErrorDomain

mkdir -p "$APP" "$OUT"
clang --target=arm64-apple-ios$MIN -fno-objc-arc -fno-stack-protector -Os -Wall -Werror -c main.m -o "$W/main.o"
"$LD" -arch arm64 -platform_version ios $MIN $SDK -syslibroot "$W/sdk" -execute -o "$APP/DSPRemote" "$W/main.o" \
  -lSystem -lobjc -framework Foundation -framework CoreFoundation -framework UIKit -framework WebKit -framework CoreBluetooth \
  -no_fixup_chains -headerpad 0x1000 -adhoc_codesign
chmod 755 "$APP/DSPRemote"

cp -R ../www "$APP/www"
cp Info.plist "$APP/Info.plist"
printf 'APPL????' > "$APP/PkgInfo"
python3 - "$APP" <<'PY'
import sys
from PIL import Image
icon = Image.open('../ios/Assets.xcassets/AppIcon.appiconset/icon.png').convert('RGB')
for name, size in (('AppIcon60x60@2x.png', 120), ('AppIcon60x60@3x.png', 180)):
    icon.resize((size, size), Image.LANCZOS).save(f'{sys.argv[1]}/{name}')
PY
rm -f "$OUT/DSPRemote.ipa"
(cd "$W" && zip -qry ipa.zip Payload)
mv "$W/ipa.zip" "$OUT/DSPRemote.ipa"
echo "Made $(cd "$OUT" && pwd)/DSPRemote.ipa"
