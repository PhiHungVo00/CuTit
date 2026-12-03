package vn.edu.uit.becutit.call;

import android.content.Context;
import android.content.SharedPreferences;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;

/** Phần Android của {@link AudioRouteManager}: AudioManager + SharedPreferences. */
@SuppressWarnings("deprecation")
final class AndroidAudioPort implements AudioRouteManager.Port, AudioRouteManager.Store {
    private static final String PREFS = "becutit_call";
    private static final String KEY = "previousAudioMode";

    private final AudioManager audio;
    private final SharedPreferences prefs;

    AndroidAudioPort(Context ctx) {
        audio = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
        prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    AudioManager audioManager() {
        return audio;
    }

    @Override
    public int getMode() {
        return audio.getMode();
    }

    @Override
    public void setMode(int mode) {
        audio.setMode(mode);
    }

    @Override
    public boolean hasWired() {
        return has(AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET);
    }

    @Override
    public boolean hasBluetooth() {
        // 26 = TYPE_BLE_HEADSET (API 31)
        return has(AudioDeviceInfo.TYPE_BLUETOOTH_SCO, 26);
    }

    private boolean has(int... types) {
        for (AudioDeviceInfo d : audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
            for (int t : types) if (d.getType() == t) return true;
        }
        return false;
    }

    @Override
    public void apply(String route) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                for (AudioDeviceInfo d : audio.getAvailableCommunicationDevices()) {
                    if (matches(route, d.getType())) {
                        audio.setCommunicationDevice(d);
                        return;
                    }
                }
                audio.clearCommunicationDevice();
                return;
            }
            boolean bluetooth = "bluetooth".equals(route);
            if (bluetooth) {
                audio.startBluetoothSco();
            } else {
                audio.stopBluetoothSco();
            }
            audio.setBluetoothScoOn(bluetooth);
            audio.setSpeakerphoneOn("speaker".equals(route));
        } catch (RuntimeException ignored) {
            // Thiếu quyền Bluetooth / thiết bị vừa rút: giữ tuyến hiện tại
        }
    }

    private static boolean matches(String route, int type) {
        switch (route) {
            case "speaker":
                return type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER;
            case "earpiece":
                return type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE;
            case "wired":
                return type == AudioDeviceInfo.TYPE_WIRED_HEADSET || type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES || type == AudioDeviceInfo.TYPE_USB_HEADSET;
            default:
                return type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || type == 26;
        }
    }

    @Override
    public void clear() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                audio.clearCommunicationDevice();
            } else {
                audio.stopBluetoothSco();
                audio.setBluetoothScoOn(false);
                audio.setSpeakerphoneOn(false);
            }
        } catch (RuntimeException ignored) {
            // không chặn việc trả chế độ âm thanh
        }
    }

    @Override
    public Integer load() {
        return prefs.contains(KEY) ? prefs.getInt(KEY, 0) : null;
    }

    @Override
    public void save(Integer mode) {
        // commit (không apply): cờ phải nằm trên đĩa kể cả khi tiến trình bị hủy ngay sau đó
        if (mode == null) prefs.edit().remove(KEY).commit();
        else prefs.edit().putInt(KEY, mode).commit();
    }
}
