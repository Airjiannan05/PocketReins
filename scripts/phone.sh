#!/usr/bin/env bash
# A virtual Android phone with the newest APK from dist/, in a window next to the editor.
set -euo pipefail
cd "$(dirname "$0")/.."
SDK="${POCKETREINS_SDK:-$HOME/.local/share/android-sdk}"
if [[ ! -x "$SDK/emulator/emulator" ]]; then
  echo "没有找到安卓模拟器: $SDK/emulator。安装方法见 docs/development.md，装在别处时请设置 POCKETREINS_SDK。" >&2
  exit 1
fi
# Its own adb port, so that a real phone and other Android tools are left alone.
export ANDROID_SDK_ROOT="$SDK" ANDROID_HOME="$SDK" ANDROID_AVD_HOME="$SDK/avd" ANDROID_ADB_SERVER_PORT=5038
# The emulator would send the phone's traffic through these.
unset http_proxy https_proxy all_proxy HTTP_PROXY HTTPS_PROXY ALL_PROXY
NAME=pocketreins IMAGE='system-images;android-35;google_apis;x86_64'
if [[ ! -f "$ANDROID_AVD_HOME/$NAME.ini" ]]; then
  mkdir -p "$ANDROID_AVD_HOME"
  echo no | "$SDK/cmdline-tools/latest/bin/avdmanager" create avd -n "$NAME" -k "$IMAGE" -d pixel_7 >/dev/null
  CONFIG="$ANDROID_AVD_HOME/$NAME.avd/config.ini"
  sed -i -E '/^(hw\.keyboard|hw\.ramSize|disk\.dataPartition\.size) *=/d' "$CONFIG"
  printf 'hw.keyboard=yes\nhw.ramSize=3072\ndisk.dataPartition.size=4G\n' >> "$CONFIG"
fi
[[ "${1:-}" == --create ]] && exit
APK="dist/$(sed -nE 's/.*"file": *"([^"]+)".*/\1/p' dist/latest.json)"
adb() { "$SDK/platform-tools/adb" -s emulator-5582 "$@"; }
if ! adb get-state >/dev/null 2>&1; then
  echo '正在开机，第一次约需一两分钟…'
  setsid "$SDK/emulator/emulator" -avd "$NAME" -port 5582 -no-boot-anim >"$SDK/emulator.log" 2>&1 &
  for _ in $(seq 180); do
    [[ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == 1 ]] && break
    kill -0 $! 2>/dev/null || { tail -5 "$SDK/emulator.log" >&2; exit 1; }
    sleep 1
  done
fi
adb install -r "$APK"
adb shell am start -n app.connect.remote/.MainActivity >/dev/null
echo "已打开 $(basename "$APK" .apk)。关闭窗口即关机，配对和设置会留在虚拟手机里。"
