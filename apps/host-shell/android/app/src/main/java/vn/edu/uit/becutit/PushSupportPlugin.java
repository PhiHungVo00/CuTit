package vn.edu.uit.becutit;

import android.content.Context;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.List;

/**
 * Cho JS biết Firebase đã khởi tạo chưa (google-services.json có mặt lúc build). Thiếu ⇒ plugin
 * @capacitor/push-notifications ném IllegalStateException trong register() và làm sập app, nên JS không được gọi nó.
 * Dùng reflection để không phụ thuộc biên dịch vào firebase-common (plugin push chỉ khai `implementation`).
 */
@CapacitorPlugin(name = "PushSupport")
public class PushSupportPlugin extends Plugin {
    @PluginMethod
    public void isConfigured(PluginCall call) {
        boolean configured = false;
        try {
            Class<?> app = Class.forName("com.google.firebase.FirebaseApp");
            Object apps = app.getMethod("getApps", Context.class).invoke(null, getContext());
            configured = apps instanceof List && !((List<?>) apps).isEmpty();
        } catch (Throwable ignored) {
            // Không có lớp Firebase hoặc lỗi bất kỳ ⇒ coi như chưa cấu hình (an toàn)
        }
        JSObject ret = new JSObject();
        ret.put("configured", configured);
        call.resolve(ret);
    }
}
