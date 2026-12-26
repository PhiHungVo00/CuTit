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

    private static AtomicFile announcementFile(Context ctx) {
        return new AtomicFile(new File(ctx.getNoBackupFilesDir(), "announcement-push-v1"));
    }

    private static SharedPreferences queue(Context ctx) {
        return ctx.getSharedPreferences("becutit.pendingPushRevocations", Context.MODE_PRIVATE);
    }

    private static SharedPreferences announcementQueue(Context ctx) {
        return ctx.getSharedPreferences("becutit.pendingAnnouncementRevocations", Context.MODE_PRIVATE);
    }

    private static JSONObject readJson(AtomicFile target) {
        try {
            return new JSONObject(new String(target.readFully(), StandardCharsets.UTF_8));
        } catch (Exception ignored) {
            return new JSONObject();
        }
    }

    private static JSONObject current(Context ctx) {
        return readJson(file(ctx));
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

    // ---------- Thông báo đẩy hàng loạt (tách riêng khỏi chat/gọi) ----------

    public static synchronized boolean acceptsAnnouncement(Context ctx, String id) {
        return id != null && !id.isEmpty() && NotificationManagerCompat.from(ctx).areNotificationsEnabled()
                && id.equals(readJson(announcementFile(ctx)).optString("consentId"))
                && !announcementQueue(ctx).contains(id);
    }

    static synchronized boolean hasAnnouncementRecord(Context ctx) {
        return !readJson(announcementFile(ctx)).optString("consentId").isEmpty();
    }

    static synchronized String readAnnouncement(Context ctx, String owner) {
        JSONObject item = readJson(announcementFile(ctx));
        if (!owner.equals(item.optString("owner"))) return "";
        String id = item.optString("consentId");
        return acceptsAnnouncement(ctx, id) ? id : "";
    }

    static synchronized String grantAnnouncement(Context ctx, String owner) throws Exception {
        if (!NotificationManagerCompat.from(ctx).areNotificationsEnabled()) return "";
        String previous = readAnnouncement(ctx, owner);
        if (!previous.isEmpty()) return previous;
        revokeAnnouncement(ctx);
        String id = UUID.randomUUID().toString();
        byte[] data = new JSONObject().put("owner", owner).put("consentId", id).toString().getBytes(StandardCharsets.UTF_8);
        AtomicFile target = announcementFile(ctx);
        FileOutputStream out = target.startWrite();
        try {
            out.write(data);
            target.finishWrite(out);
        } catch (Exception error) {
            target.failWrite(out);
            throw error;
        }
        return readAnnouncement(ctx, owner);
    }

    static synchronized void revokeAnnouncement(Context ctx) {
        JSONObject old = readJson(announcementFile(ctx));
        String id = old.optString("consentId");
        if (!id.isEmpty()) announcementQueue(ctx).edit().putString(id, old.optString("owner")).commit();
        announcementFile(ctx).delete();
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) return;
        for (StatusBarNotification n : nm.getActiveNotifications()) {
            String tag = n.getTag();
            if (tag != null && tag.startsWith(AnnouncementRules.TAG_PREFIX)) {
                nm.cancel(tag, n.getId());
            }
        }
    }

    static synchronized JSONArray pendingAnnouncements(Context ctx, String owner) {
        JSONArray ids = new JSONArray();
        for (Map.Entry<String, ?> e : announcementQueue(ctx).getAll().entrySet()) {
            if (owner.equals(e.getValue())) ids.put(e.getKey());
        }
        return ids;
    }

    static synchronized void clearedAnnouncement(Context ctx, String owner, String id) {
        if (owner.equals(announcementQueue(ctx).getString(id, null))) announcementQueue(ctx).edit().remove(id).apply();
    }
}
