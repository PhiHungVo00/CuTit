package vn.edu.uit.becutit.rn.push

import android.app.NotificationManager
import android.content.Context
import android.content.SharedPreferences
import android.util.AtomicFile
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

/**
 * Lưu đồng ý thông báo đẩy ngay ở phía Android (noBackupFilesDir, không lưu FCM token):
 * tách riêng hai loại — (1) tin nhắn/cuộc gọi/bạn bè, (2) thông báo hàng loạt.
 * Kiểm soát ngay cả khi JS/React chưa chạy (cold start / bị giết nền).
 */
object PushConsentStore {
    private const val SOCIAL_FILE = "social-push-v1"
    private const val SOCIAL_QUEUE = "becutit.rn.pendingPushRevocations"
    private const val ANN_FILE = "announcement-push-v1"
    private const val ANN_QUEUE = "becutit.rn.pendingAnnouncementRevocations"
    private const val CALL_NONCES = "becutit.rn.callNonces"

    private fun file(ctx: Context, name: String) = AtomicFile(File(ctx.noBackupFilesDir, name))
    private fun prefs(ctx: Context, name: String): SharedPreferences =
        ctx.getSharedPreferences(name, Context.MODE_PRIVATE)

    private fun readJson(target: AtomicFile): JSONObject = runCatching {
        JSONObject(String(target.readFully(), Charsets.UTF_8))
    }.getOrDefault(JSONObject())

    private fun writeJson(target: AtomicFile, value: JSONObject) {
        val bytes = value.toString().toByteArray(Charsets.UTF_8)
        val out = target.startWrite()
        try {
            out.write(bytes)
            target.finishWrite(out)
        } catch (err: Exception) {
            target.failWrite(out)
            throw err
        }
    }

    // ---------- Tin nhắn / cuộc gọi / bạn bè ----------

    @Synchronized
    fun acceptsSocial(ctx: Context, consentId: String?): Boolean {
        if (consentId.isNullOrEmpty()) return false
        if (!NotificationManagerCompat.from(ctx).areNotificationsEnabled()) return false
        return consentId == readJson(file(ctx, SOCIAL_FILE)).optString("consentId") &&
            !prefs(ctx, SOCIAL_QUEUE).contains(consentId)
    }

    @Synchronized
    fun hasSocialRecord(ctx: Context): Boolean =
        readJson(file(ctx, SOCIAL_FILE)).optString("consentId").isNotEmpty()

    @Synchronized
    fun readSocial(ctx: Context, owner: String): String {
        val item = readJson(file(ctx, SOCIAL_FILE))
        if (owner != item.optString("owner")) return ""
        val id = item.optString("consentId")
        return if (acceptsSocial(ctx, id)) id else ""
    }

    @Synchronized
    fun grantSocial(ctx: Context, owner: String): String {
        if (!NotificationManagerCompat.from(ctx).areNotificationsEnabled()) return ""
        val existing = readSocial(ctx, owner)
        if (existing.isNotEmpty()) return existing
        revokeSocial(ctx)
        val id = UUID.randomUUID().toString()
        writeJson(file(ctx, SOCIAL_FILE), JSONObject().put("owner", owner).put("consentId", id))
        return readSocial(ctx, owner)
    }

    @Synchronized
    fun revokeSocial(ctx: Context) {
        val old = readJson(file(ctx, SOCIAL_FILE))
        val id = old.optString("consentId")
        if (id.isNotEmpty()) {
            prefs(ctx, SOCIAL_QUEUE).edit().putString(id, old.optString("owner")).commit()
        }
        file(ctx, SOCIAL_FILE).delete()
        val nm = ctx.getSystemService(NotificationManager::class.java)
        if (nm != null) {
            for (n in nm.activeNotifications) {
                val tag = n.tag ?: continue
                if (tag.startsWith(PushRules.CALL_TAG_PREFIX) || tag.startsWith(PushRules.MESSAGE_TAG_PREFIX)) {
                    nm.cancel(tag, n.id)
                }
            }
        }
        prefs(ctx, CALL_NONCES).edit().clear().apply()
    }

    @Synchronized
    fun pendingSocial(ctx: Context, owner: String): JSONArray {
        val arr = JSONArray()
        for ((k, v) in prefs(ctx, SOCIAL_QUEUE).all) {
            if (owner == v) arr.put(k)
        }
        return arr
    }

    @Synchronized
    fun clearSocialPending(ctx: Context, owner: String, consentId: String) {
        val q = prefs(ctx, SOCIAL_QUEUE)
        if (owner == q.getString(consentId, null)) q.edit().remove(consentId).apply()
    }

    // ---------- Thông báo hàng loạt ----------

    @Synchronized
    fun acceptsAnnouncement(ctx: Context, consentId: String?): Boolean {
        if (consentId.isNullOrEmpty()) return false
        if (!NotificationManagerCompat.from(ctx).areNotificationsEnabled()) return false
        return consentId == readJson(file(ctx, ANN_FILE)).optString("consentId") &&
            !prefs(ctx, ANN_QUEUE).contains(consentId)
    }

    @Synchronized
    fun hasAnnouncementRecord(ctx: Context): Boolean =
        readJson(file(ctx, ANN_FILE)).optString("consentId").isNotEmpty()

    @Synchronized
    fun readAnnouncement(ctx: Context, owner: String): String {
        val item = readJson(file(ctx, ANN_FILE))
        if (owner != item.optString("owner")) return ""
        val id = item.optString("consentId")
        return if (acceptsAnnouncement(ctx, id)) id else ""
    }

    @Synchronized
    fun grantAnnouncement(ctx: Context, owner: String): String {
        if (!NotificationManagerCompat.from(ctx).areNotificationsEnabled()) return ""
        val existing = readAnnouncement(ctx, owner)
        if (existing.isNotEmpty()) return existing
        revokeAnnouncement(ctx)
        val id = UUID.randomUUID().toString()
        writeJson(file(ctx, ANN_FILE), JSONObject().put("owner", owner).put("consentId", id))
        return readAnnouncement(ctx, owner)
    }

    @Synchronized
    fun revokeAnnouncement(ctx: Context) {
        val old = readJson(file(ctx, ANN_FILE))
        val id = old.optString("consentId")
        if (id.isNotEmpty()) {
            prefs(ctx, ANN_QUEUE).edit().putString(id, old.optString("owner")).commit()
        }
        file(ctx, ANN_FILE).delete()
        val nm = ctx.getSystemService(NotificationManager::class.java)
        if (nm != null) {
            for (n in nm.activeNotifications) {
                val tag = n.tag ?: continue
                if (tag.startsWith(PushRules.ANNOUNCEMENT_TAG_PREFIX)) {
                    nm.cancel(tag, n.id)
                }
            }
        }
    }

    @Synchronized
    fun pendingAnnouncement(ctx: Context, owner: String): JSONArray {
        val arr = JSONArray()
        for ((k, v) in prefs(ctx, ANN_QUEUE).all) {
            if (owner == v) arr.put(k)
        }
        return arr
    }

    @Synchronized
    fun clearAnnouncementPending(ctx: Context, owner: String, consentId: String) {
        val q = prefs(ctx, ANN_QUEUE)
        if (owner == q.getString(consentId, null)) q.edit().remove(consentId).apply()
    }

    @Synchronized
    fun hasAnyConsent(ctx: Context): Boolean = hasSocialRecord(ctx) || hasAnnouncementRecord(ctx)

    // ---------- Nonce chống giả mạo nút Trả lời/Từ chối cuộc gọi ----------

    @Synchronized
    fun issueCallNonce(ctx: Context, callId: String): String? {
        val p = prefs(ctx, CALL_NONCES)
        val now = System.currentTimeMillis()
        val closed = p.getString(PushRules.closedKey(callId), null)
        if (closed != null && !PushRules.nonceExpired(closed, now)) return null
        val active = p.getString(callId, null)
        if (active != null && !PushRules.nonceExpired(active, now)) return null
        val nonce = PushRules.newNonce()
        p.edit().putString(callId, PushRules.nonceEntry(nonce, now + PushRules.NONCE_MS)).commit()
        return nonce
    }

    @Synchronized
    fun consumeCallNonce(ctx: Context, callId: String, given: String?): Boolean {
        val p = prefs(ctx, CALL_NONCES)
        val now = System.currentTimeMillis()
        val entry = p.getString(callId, null) ?: return false
        if (!PushRules.nonceMatches(entry, given, now)) return false
        p.edit().remove(callId).commit()
        return true
    }

    @Synchronized
    fun closeCall(ctx: Context, callId: String) {
        val p = prefs(ctx, CALL_NONCES)
        val now = System.currentTimeMillis()
        val editor = p.edit()
        for ((k, v) in p.all) {
            if (v is String && PushRules.nonceExpired(v, now)) editor.remove(k)
        }
        editor.remove(callId)
        editor.putString(PushRules.closedKey(callId), PushRules.nonceEntry("closed", now + PushRules.NONCE_MS))
        editor.commit()
    }
}
