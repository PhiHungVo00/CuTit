#!/usr/bin/env bash
set -uo pipefail
api="$1"; audio="$2"; shift 2
sudo chown "$(id -u)" /dev/kvm; sudo chmod u+rw /dev/kvm
export ANDROID_AVD_HOME="$RUNNER_TEMP/avd"
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
mkdir -p "$ANDROID_AVD_HOME"
image="system-images;android-$api;google_apis;x86_64"
sdkmanager --install emulator "$image" >/dev/null 2>&1
avdmanager create avd --name thu --device pixel_7 --package "$image" <<< no >/dev/null 2>&1
cfg="$ANDROID_AVD_HOME/thu.avd/config.ini"
sed -i '/^hw.audio/d' "$cfg"; printf 'hw.audioInput=yes\nhw.audioOutput=yes\n' >> "$cfg"
emulator -version | head -1; grep -E 'ncore|ramSize' "$cfg"
log="$RUNNER_TEMP/emu.log"
export PULSE_SINK=cutit-playback PULSE_SOURCE=cutit.monitor QT_QPA_PLATFORM=xcb
xvfb-run -a -s '-screen 0 1600x2600x24 -nolisten tcp' emulator -avd thu -port 5554 -accel on -gpu software \
  -no-snapshot -no-boot-anim -verbose -audio "$audio" -allow-host-audio -camera-back none -camera-front none -no-metrics "$@" >"$log" 2>&1 &
A="adb -s emulator-5554"
adb start-server >/dev/null 2>&1
for i in $(seq 150); do [[ "$(timeout 5 $A shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == 1 ]] && break; sleep 2; done
echo "boot sau $SECONDS giây"
timeout 10 $A emu avd hostmicon
sleep 15
timeout 10 $A root; sleep 4; timeout 20 $A wait-for-device
measure() {
  echo "##### $1"
  for n in 1 2 3; do
    timeout 15 $A shell 'rm -f /data/local/tmp/c.wav; tinycap /data/local/tmp/c.wav -D 0 -d 0 -c 2 -r 48000 -b 16 -T 3' | grep Captured
    timeout 10 $A pull /data/local/tmp/c.wav "$RUNNER_TEMP/c.wav" >/dev/null 2>&1
    python3 - "$RUNNER_TEMP/c.wav" <<'PY'
import struct, sys
data = open(sys.argv[1], 'rb').read()[44:]
data = data[:len(data) // 4 * 4]
v = [x[0] for x in struct.iter_unpack('<h', data)]
half = v[len(v) // 2:]
print('  khung', len(v) // 2, 'rms nửa sau %.5f' % ((sum(x * x for x in half) / max(1, len(half))) ** .5 / 32768))
PY
    sleep 6
  done
  timeout 10 $A shell 'dumpsys media.audio_flinger' | grep -iE 'Input thread|Standby:' | tr '\n' ' '; echo
}
echo '##### kernel'; timeout 10 $A shell 'uname -a; dmesg | grep -iE "virtio_snd|virtio-snd|alsa|underrun|vq timeout" | tail -30'
echo '##### card'; timeout 10 $A shell 'cat /proc/asound/cards /proc/asound/pcm; ls /system/bin/tiny* /vendor/bin/tiny* 2>/dev/null; ps -A | grep -i audio; getprop | grep -iE "audio|ranchu"'
echo '##### policy'; timeout 10 $A shell 'dumpsys media.audio_flinger' | grep -iE 'Output thread|Input thread|sample rate|Standby|HAL|written|Total' | head -40
measure 'trước'
echo '##### khởi động lại audio HAL'
if [[ "$RESTART" == 1 ]]; then
  timeout 20 $A shell 'setprop ctl.restart vendor.audio-hal; sleep 1; setprop ctl.restart audioserver'
else
  echo 'đối chứng: không khởi động lại'
fi
sleep 10
measure 'sau khi khởi động lại HAL'
echo '##### kernel sau'; timeout 10 $A shell 'dmesg | grep -iE "virtio_snd|virtio-snd|alsa|underrun|vq timeout" | tail -30'
echo '##### host'; pactl list short sink-inputs; pactl list short source-outputs
echo '##### emulator'; grep -iE 'audio|snd|sound|pulse|soundhw|mic' "$log" | cut -c1-240 | tail -50
timeout 10 $A emu kill
