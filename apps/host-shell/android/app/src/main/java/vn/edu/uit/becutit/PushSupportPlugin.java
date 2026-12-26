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

    @PluginMethod
    public void readConsent(PluginCall call) {
        String owner = call.getString("owner", "");
        JSObject out = new JSObject();
        out.put("consentId", PushConsent.read(getContext(), owner));
        out.put("hasRecord", PushConsent.hasRecord(getContext()));
        out.put("pending", PushConsent.pending(getContext(), owner));
        call.resolve(out);
    }

    @PluginMethod
    public void grantConsent(PluginCall call) {
        String owner = call.getString("owner", "");
        if (owner.isEmpty()) {
            call.reject("Missing account");
            return;
        }
        try {
            JSObject out = new JSObject();
            out.put("consentId", PushConsent.grant(getContext(), owner));
            call.resolve(out);
        } catch (Exception ignored) {
            call.reject("Cannot save notification preference");
        }
    }

    @PluginMethod
    public void revokeConsent(PluginCall call) {
        PushConsent.revoke(getContext());
        call.resolve();
    }

    @PluginMethod
    public void confirmRevocation(PluginCall call) {
        PushConsent.cleared(getContext(), call.getString("owner", ""), call.getString("consentId", ""));
        call.resolve();
    }

    @PluginMethod
    public void readAnnouncementConsent(PluginCall call) {
        String owner = call.getString("owner", "");
        JSObject out = new JSObject();
        out.put("consentId", PushConsent.readAnnouncement(getContext(), owner));
        out.put("hasRecord", PushConsent.hasAnnouncementRecord(getContext()));
        out.put("pending", PushConsent.pendingAnnouncements(getContext(), owner));
        call.resolve(out);
    }

    @PluginMethod
    public void grantAnnouncementConsent(PluginCall call) {
        String owner = call.getString("owner", "");
        if (owner.isEmpty()) {
            call.reject("Missing account");
            return;
        }
        try {
            JSObject out = new JSObject();
            out.put("consentId", PushConsent.grantAnnouncement(getContext(), owner));
            call.resolve(out);
        } catch (Exception ignored) {
            call.reject("Cannot save announcement preference");
        }
    }

    @PluginMethod
    public void revokeAnnouncementConsent(PluginCall call) {
        PushConsent.revokeAnnouncement(getContext());
        call.resolve();
    }

    @PluginMethod
    public void confirmAnnouncementRevocation(PluginCall call) {
        PushConsent.clearedAnnouncement(getContext(), call.getString("owner", ""), call.getString("consentId", ""));
        call.resolve();
    }
}
