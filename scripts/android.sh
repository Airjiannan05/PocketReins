#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
SDK="${ANDROID_HOME:-$PWD/.build}"
TOOLS="${BUILD_TOOLS:-$SDK/build-tools/35.0.0}"
JAR="${ANDROID_JAR:-$SDK/platforms/android-35/android.jar}"
if [[ ! -x "$TOOLS/aapt2" ]]; then TOOLS="$SDK/tools/android-15"; fi
if [[ ! -f "$JAR" ]]; then JAR="$SDK/android-35/android.jar"; fi
if [[ ! -x "$TOOLS/aapt2" || ! -f "$JAR" ]]; then
  echo '需要 Android SDK Platform 35 与 Build Tools 35.0.0，请设置 ANDROID_HOME。' >&2
  exit 1
fi
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK"/{classes,assets,dex} dist
VERSION=$(sed -n 's/.*versionName="\([^"]*\)".*/\1/p' android/AndroidManifest.xml)
CODE=$(sed -n 's/.*versionCode="\([^"]*\)".*/\1/p' android/AndroidManifest.xml)
if [[ "$VERSION" != "$(node -p 'require("./package.json").version')" ]]; then
  echo 'android/AndroidManifest.xml 与 package.json 的版本号不一致。' >&2
  exit 1
fi
OUT="dist/PocketReins-$VERSION.apk"
node scripts/assets.js "$WORK/assets"
"$TOOLS/aapt2" compile --dir android/res -o "$WORK/res.zip"
"$TOOLS/aapt2" link -o "$WORK/app.apk" -I "$JAR" -A "$WORK/assets" --manifest android/AndroidManifest.xml "$WORK/res.zip"
java -m jdk.compiler/com.sun.tools.javac.Main -encoding UTF-8 -source 8 -target 8 -bootclasspath "$TOOLS/core-lambda-stubs.jar:$JAR" -d "$WORK/classes" android/src/app/connect/remote/*.java
"$TOOLS/d8" --min-api 28 --lib "$JAR" --output "$WORK/dex" "$WORK"/classes/app/connect/remote/*.class
(cd "$WORK/dex" && zip -q "$WORK/app.apk" classes.dex)
"$TOOLS/zipalign" -f 4 "$WORK/app.apk" "$WORK/aligned.apk"
umask 077
KEYDIR="${CONNECT_SIGN_DIR:-$HOME/.local/share/connect-signing}"
mkdir -p "$KEYDIR"
if [[ ! -f "$KEYDIR/release.p12" ]]; then
  openssl rand -hex 32 > "$KEYDIR/password"
  keytool -genkeypair -storetype PKCS12 -keystore "$KEYDIR/release.p12" -alias connect -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=PocketReins Personal" -storepass:file "$KEYDIR/password"
fi
"$TOOLS/apksigner" sign --ks "$KEYDIR/release.p12" --ks-key-alias connect --ks-pass "file:$KEYDIR/password" --v4-signing-enabled false --out "$OUT" "$WORK/aligned.apk"
"$TOOLS/apksigner" verify --verbose --print-certs "$OUT"
"$TOOLS/zipalign" -c 4 "$OUT"
(cd dist && sha256sum "${OUT#dist/}" | tee "${OUT#dist/}.sha256")
# Written last: the computer offers this package to the phone the next time it starts.
printf '{"version":"%s","code":%s,"file":"%s","sha256":"%s"}\n' "$VERSION" "$CODE" "${OUT#dist/}" "$(sha256sum "$OUT" | cut -d' ' -f1)" > dist/latest.json
chmod 644 "$OUT" "$OUT.sha256" dist/latest.json
