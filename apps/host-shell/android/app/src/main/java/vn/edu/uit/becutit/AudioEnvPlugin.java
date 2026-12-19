package vn.edu.uit.becutit;

import android.content.Context;
import android.media.AudioManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Môi trường âm thanh cho app:
 * - `silent` (giữ nguyên cho CHUÔNG CUỘC GỌI): máy ở chế độ im lặng/rung (ringer != NORMAL)
 *   hoặc app khác đang phát nhạc (isMusicActive) ⇒ không phát chuông.
 * - `isMusicActive`: AudioManager.isMusicActive() (app khác hoặc âm ngắn của chính app đang phát).
 *   NHẠC NỀN chỉ dùng trường này: máy rung/im lặng vẫn phát nhạc, chỉ không giành loa khi app khác đang phát.
 *
 * KHÔNG tự xin AudioFocus ở đây: WebView (Chromium) tự xin focus mỗi khi một phần tử audio phát, nên một yêu cầu
 * focus riêng của plugin bị chính Chromium giành lại ngay (đã thử trên AVD: nhạc vừa phát đã bị báo "mất focus"
 * và tự dừng). Khi app khác giành loa, Chromium nhận AUDIOFOCUS_LOSS và tự tạm dừng phần tử audio.
 */
@CapacitorPlugin(name = "AudioEnv")
public class AudioEnvPlugin extends Plugin {

    @PluginMethod
    public void isSilent(PluginCall call) {
        AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        boolean silent = false;
        boolean isMusicActive = false;
        if (am != null) {
            isMusicActive = am.isMusicActive();
            silent = am.getRingerMode() != AudioManager.RINGER_MODE_NORMAL || isMusicActive;
        }
        JSObject ret = new JSObject();
        ret.put("silent", silent);
        ret.put("isMusicActive", isMusicActive);
        call.resolve(ret);
    }
}
