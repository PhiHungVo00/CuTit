package vn.edu.uit.becutit;

import android.app.NotificationManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.service.notification.StatusBarNotification;
import android.util.AtomicFile;

import androidx.core.app.NotificationManagerCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.UUID;

/**
 * Android phải kiểm được sự đồng ý ngay cả khi WebView không chạy. Không lưu token Firebase.
 * Quyết định chỉ có hiệu lực trên bản cài này, không đi theo Android Backup.
 */
public final class PushConsent {
    private PushConsent() {}

    private static AtomicFile file(Context ctx) {
        return new AtomicFile(new File(ctx.getNoBackupFilesDir(), "social-push-v1"));
    }

    private static SharedPreferences queue(Context ctx) {
        return ctx.getSharedPreferences("becutit.pendingPushRevocations", Context.MODE_PRIVATE);
    }

    private static JSONObject current(Context ctx) {
        try {
            return new JSONObject(new String(file(ctx).readFully(), StandardCharsets.UTF_8));
        } catch (Exception ignored) {
            return new JSONObject();
        }
    }

    public static synchronized boolean accepts(Context ctx, String id) {
        return id != null && !id.isEmpty() && NotificationManagerCompat.from(ctx).areNotificationsEnabled()
                && id.equals(current(ctx).optString("consentId")) && !queue(ctx).contains(id);
    }

    static synchronized boolean hasRecord(Context ctx) {
        return !current(ctx).optString("consentId").isEmpty();
    }

    static synchronized String read(Context ctx, String owner) {
        JSONObject item = current(ctx);
        if (!owner.equals(item.optString("owner"))) return "";
        String id = item.optString("consentId");
        return accepts(ctx, id) ? id : "";
    }

    static synchronized String grant(Context ctx, String owner) throws Exception {
        if (!NotificationManagerCompat.from(ctx).areNotificationsEnabled()) return "";
        String previous = read(ctx, owner);
        if (!previous.isEmpty()) return previous;
        revoke(ctx);
        String id = UUID.randomUUID().toString();
        byte[] data = new JSONObject().put("owner", owner).put("consentId", id).toString().getBytes(StandardCharsets.UTF_8);
        AtomicFile target = file(ctx);
        FileOutputStream out = target.startWrite();
        try {
            out.write(data);
            target.finishWrite(out);
        } catch (Exception error) {
            target.failWrite(out);
            throw error;
        }
        return read(ctx, owner);
    }

    static synchronized void revoke(Context ctx) {
        JSONObject old = current(ctx);
        String id = old.optString("consentId");
        if (!id.isEmpty()) queue(ctx).edit().putString(id, old.optString("owner")).commit();
        file(ctx).delete();
        // Không cancelAll: giữ nhắc học và dịch vụ cuộc gọi đang diễn ra.
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) return;
        for (StatusBarNotification n : nm.getActiveNotifications()) {
            String tag = n.getTag();
            if (tag != null && (tag.startsWith("call:") || tag.startsWith("cid:"))) {
                nm.cancel(tag, n.getId());
            }
        }
        ctx.getSharedPreferences("becutit.callNonces", Context.MODE_PRIVATE).edit().clear().apply();
    }

    static synchronized JSONArray pending(Context ctx, String owner) {
        JSONArray ids = new JSONArray();
        for (Map.Entry<String, ?> e : queue(ctx).getAll().entrySet()) {
            if (owner.equals(e.getValue())) ids.put(e.getKey());
        }
        return ids;
    }

    static synchronized void cleared(Context ctx, String owner, String id) {
        if (owner.equals(queue(ctx).getString(id, null))) queue(ctx).edit().remove(id).apply();
    }
}
