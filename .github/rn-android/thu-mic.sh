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
  timeout 10 $A logcat -c
  for i in 1 2 3 4 5 6; do timeout 5 $A shell input keyevent KEYCODE_VOLUME_UP; timeout 5 $A shell input keyevent KEYCODE_VOLUME_DOWN; sleep 0.5; done
  timeout 10 $A shell 'cmd media_session volume --show --stream 3 --set 5' >/dev/null 2>&1
  if timeout 5 $A shell 'command -v tinycap' ; then timeout 10 $A shell 'tinycap /data/local/tmp/c.wav -D 0 -d 0 -c 2 -r 48000 -b 16 -T 2; ls -l /data/local/tmp/c.wav'; fi
  sleep 2
  echo "ranchu lỗi ghi=$(timeout 10 $A logcat -d | grep -c 'pcmWrite:.*failure') đọc=$(timeout 10 $A logcat -d | grep -c 'pcmRead:.*failure')"
  timeout 10 $A logcat -d | grep -iE 'ranchu|tinyalsa|audio_hw|AudioFlinger|audiohal' | grep -v 'pcmWrite:.*failure\|pcmRead:.*failure' | head -30
  timeout 10 $A shell 'for f in /proc/asound/card*/pcm*/sub*/status /proc/asound/card*/pcm*/sub*/hw_params; do echo "-- $f"; cat $f; done'
}
echo '##### kernel'; timeout 10 $A shell 'uname -a; dmesg | grep -iE "snd|sound|audio|alsa|hda|virtio" | tail -60'
echo '##### card'; timeout 10 $A shell 'cat /proc/asound/cards /proc/asound/pcm; ls /system/bin/tiny* /vendor/bin/tiny* 2>/dev/null; ps -A | grep -i audio; getprop | grep -iE "audio|ranchu"'
echo '##### policy'; timeout 10 $A shell 'dumpsys media.audio_flinger' | grep -iE 'Output thread|Input thread|sample rate|Standby|HAL|written|Total' | head -40
measure 'trước'
echo '##### khởi động lại audio HAL'
timeout 20 $A shell 'for s in $(getprop | sed -n "s/^\[init.svc.\([^]]*audio[^]]*\)\].*/\1/p"); do echo "restart $s"; setprop ctl.restart $s; done'
sleep 10
measure 'sau khi khởi động lại HAL'
echo '##### kernel sau'; timeout 10 $A shell 'dmesg | grep -iE "snd|sound|audio|alsa|hda|virtio" | tail -30'
echo '##### host'; pactl list short sink-inputs; pactl list short source-outputs
echo '##### emulator'; grep -iE 'audio|snd|sound|pulse|soundhw|mic' "$log" | cut -c1-240 | tail -50
timeout 10 $A emu kill
