#!/usr/bin/env bash
#
# Build the Dhibayyuu Sub-City Android APK (WebView shell around the web app).
#
# Toolchain: no Gradle, no full Android SDK needed —
#   aapt2 + zipalign + apksigner from build-tools r34,
#   android.jar from platform android-34,
#   ECJ (Eclipse compiler jar) running on the sandbox JRE for javac-free
#   compilation, d8 (R8) for dexing.
#
# Output: download/Dhibayyuu-SubCity-v$VERSION_NAME.apk
# Signing: android/keystore/dhibayyuu-release.keystore (generated on first run)
#          store/key password: dhibayyuu2026   alias: dhibayyuu
set -euo pipefail

ROOT=/home/z/my-project
BT=$ROOT/android-build/sdk/android-14
AJ=$ROOT/android-build/sdk/android-34/android.jar
ECJ=$ROOT/android-build/sdk/ecj.jar
PROJ=$ROOT/android
W=$ROOT/android-build/work
OUT=$ROOT/download
KS=$ROOT/android/keystore/dhibayyuu-release.keystore

PKG=com.bishoftu.dhibayyuu
VERSION_CODE=1
VERSION_NAME=1.0.0
APK_NAME="Dhibayyuu-SubCity-v${VERSION_NAME}.apk"
KS_PASS=dhibayyuu2026

for f in "$BT/aapt2" "$BT/zipalign" "$BT/apksigner" "$AJ" "$ECJ"; do
  test -f "$f" || { echo "MISSING toolchain file: $f"; exit 1; }
done

# --- signing key (generate once, kept in repo for future updates) ---
if [ ! -f "$KS" ]; then
  mkdir -p "$(dirname "$KS")"
  keytool -genkeypair -keystore "$KS" -alias dhibayyuu \
    -storepass "$KS_PASS" -keypass "$KS_PASS" \
    -keyalg RSA -keysize 2048 -validity 10950 \
    -dname "CN=Dhibayyuu Sub-City, OU=Bishoftu City Administration, O=Dhibayyuu Sub-City, L=Bishoftu, ST=Oromia, C=ET"
  echo "keystore generated: $KS"
fi

# --- clean workdir ---
rm -rf "$W"
mkdir -p "$W/gen" "$W/classes" "$W/dex" "$OUT"

# --- 1. resources -> res.zip ---
"$BT/aapt2" compile --dir "$PROJ/res" -o "$W/res.zip"

# --- 2. link -> base apk + R.java ---
"$BT/aapt2" link -o "$W/base.apk" \
  -I "$AJ" \
  --manifest "$PROJ/AndroidManifest.xml" \
  --java "$W/gen" \
  --min-sdk-version 21 \
  --target-sdk-version 34 \
  --version-code "$VERSION_CODE" \
  --version-name "$VERSION_NAME" \
  --auto-add-overlay \
  "$W/res.zip"

# --- 3. compile java (ECJ on the JRE, java 8 compliance, no AndroidX) ---
SOURCES=$(find "$W/gen" "$PROJ/src" -name '*.java')
echo "compiling:"; echo "$SOURCES"
# shellcheck disable=SC2086
java -jar "$ECJ" -source 8 -target 8 -encoding UTF-8 -nowarn \
  -cp "$AJ" -d "$W/classes" $SOURCES 2>&1
ECJ_EXIT=$?
echo "ECJ exit: $ECJ_EXIT"
PKG_PATH=${PKG//./\/}
if [ "$ECJ_EXIT" -ne 0 ] || [ ! -f "$W/classes/$PKG_PATH/MainActivity.class" ]; then
  echo "compile failed"
  exit 1
fi

# --- 4. dex (d8) ---
# shellcheck disable=SC2086
"$BT/d8" --release --min-api 21 --lib "$AJ" --output "$W/dex" \
  $(find "$W/classes" -name '*.class')
test -f "$W/dex/classes.dex" || { echo "dex failed"; exit 1; }

# --- 5. add classes.dex into the apk ---
( cd "$W/dex" && zip -q -X "$W/base.apk" classes.dex )

# --- 6. align ---
"$BT/zipalign" -f -p 4 "$W/base.apk" "$W/aligned.apk"

# --- 7. sign ---
"$BT/apksigner" sign \
  --ks "$KS" --ks-key-alias dhibayyuu \
  --ks-pass "pass:$KS_PASS" --key-pass "pass:$KS_PASS" \
  --out "$OUT/$APK_NAME" "$W/aligned.apk"

# --- 8. verify ---
echo "=== verify ==="
"$BT/apksigner" verify --print-certs "$OUT/$APK_NAME" | head -5
"$BT/aapt2" dump badging "$OUT/$APK_NAME" | grep -E "^package|^application-label|^sdkVersion|^targetSdkVersion|^launchable-activity|^application: " || true
echo "=== done: $OUT/$APK_NAME ($(du -h "$OUT/$APK_NAME" | cut -f1)) ==="
