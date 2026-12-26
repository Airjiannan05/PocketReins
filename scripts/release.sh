#!/usr/bin/env bash
# One package with the computer side and the matching phone app.
set -euo pipefail
cd "$(dirname "$0")/.."
npm test
node scripts/secrets.js
bash scripts/android.sh
VERSION=$(node -p 'require("./package.json").version')
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/PocketReins/dist"
cp -r .gitignore .gitleaks.toml .githooks .github README.md README.en.md LICENSE VERIFICATION.md pocketreins connect package.json package-lock.json app bridge ui android scripts test docs "$WORK/PocketReins/"
cp "dist/PocketReins-$VERSION.apk" "dist/PocketReins-$VERSION.apk.sha256" dist/latest.json "$WORK/PocketReins/dist/"
# The APK is unpacked for the check, so that its contents are searched as well.
mkdir "$WORK/check"
cp -r "$WORK/PocketReins" "$WORK/check/"
unzip -q "dist/PocketReins-$VERSION.apk" -d "$WORK/check/apk"
node scripts/secrets.js "$WORK/check"
rm -f "dist/PocketReins-$VERSION.zip"
(cd "$WORK" && zip -qr release.zip PocketReins)
mv "$WORK/release.zip" "dist/PocketReins-$VERSION.zip"
echo "发布包: dist/PocketReins-$VERSION.zip"
