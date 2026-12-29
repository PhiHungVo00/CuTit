#!/usr/bin/env bash
set -uo pipefail
cores="$1"; restart="$2"; settle="$3"; shift 3
sudo chown "$(id -u)" /dev/kvm; sudo chmod u+rw /dev/kvm
export ANDROID_AVD_HOME="$RUNNER_TEMP/cutit-rn-avd" ANDROID_SERIAL=emulator-5554
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
mkdir -p "$ANDROID_AVD_HOME" "$RUNNER_TEMP/cutit-rn-screenshots"
image="system-images;android-35;google_apis;x86_64"
sdkmanager --install emulator "$image" >/dev/null 2>&1
avdmanager create avd --name cutit-rn-smoke --device pixel_7 --package "$image" <<< no >/dev/null 2>&1
cfg="$ANDROID_AVD_HOME/cutit-rn-smoke.avd/config.ini"
sed -i '/^hw.audioInput/d;/^hw.cpu.ncore/d' "$cfg"; printf 'hw.audioInput=yes\nhw.cpu.ncore=%s\n' "$cores" >> "$cfg"
nproc; grep -E 'ncore|ramSize' "$cfg"
log="$RUNNER_TEMP/emu.log"
export PULSE_SINK=cutit-playback PULSE_SOURCE=cutit.monitor QT_QPA_PLATFORM=xcb
xvfb-run -a -s '-screen 0 1600x2600x24 -nolisten tcp' emulator -avd cutit-rn-smoke -port 5554 -accel on -gpu software \
  -no-snapshot -no-boot-anim -audio pa -allow-host-audio -feature VirtioSndCard -camera-back none -camera-front none -no-metrics "$@" >"$log" 2>&1 &
A="adb -s emulator-5554"
adb start-server >/dev/null 2>&1
for i in $(seq 150); do [[ "$(timeout 5 $A shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == 1 ]] && break; sleep 2; done
echo "boot sau $SECONDS giây"
timeout 10 $A emu avd hostmicon
sleep "$settle"
load() { echo "tải khách: $(timeout 5 $A shell cat /proc/loadavg | tr -d '\r') | máy chủ: $(cat /proc/loadavg)"; timeout 8 $A shell 'top -b -n 1 -m 8 -q -o %CPU,NAME' | head -9; }
load
if [[ "$restart" == 1 ]]; then
  timeout 10 $A root; sleep 3; timeout 20 $A wait-for-device
  timeout 20 $A shell 'setprop ctl.restart vendor.audio-hal; sleep 1; setprop ctl.restart audioserver'
  timeout 10 $A unroot; sleep 3; timeout 20 $A wait-for-device; sleep 5
fi
for n in 1 2 3; do
  echo "##### lượt $n"
  timeout 240 node apps/mobile/scripts/emulator-smoke.mjs --preflight-mic 2>&1 | grep -v 'stage='
  load
done
timeout 10 $A emu kill
exit 0
