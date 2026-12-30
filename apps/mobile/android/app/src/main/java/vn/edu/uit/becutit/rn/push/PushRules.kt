package vn.edu.uit.becutit.rn.push

import java.security.MessageDigest
import java.security.SecureRandom
import java.util.regex.Pattern

/**
 * Phần thuần (test được trên JVM) của thông báo đẩy:
 * tin nhắn, cuộc gọi đến/kết thúc, thông báo hàng loạt (khớp AnnouncementRules/IncomingCallRules/NotificationMessage bên Capacitor).
 */
object PushRules {
    const val ACTION_ANSWER = "vn.edu.uit.becutit.rn.CALL_ANSWER"
    const val ACTION_DECLINE = "vn.edu.uit.becutit.rn.CALL_DECLINE"
    const val EXTRA_CALL_ID = "callId"
    const val EXTRA_CONSENT = "consentId"
    const val EXTRA_PUSH_CONSENT = "pushConsentId"
    const val EXTRA_ANNOUNCEMENT_CONSENT = "announcementConsentId"
    const val EXTRA_CONVERSATION = "conversationId"
    const val EXTRA_VIDEO = "video"
    const val EXTRA_NONCE = "nonce"

    const val ANNOUNCEMENT_TAG_PREFIX = "ann:"
    const val CALL_TAG_PREFIX = "call:"
    const val MESSAGE_TAG_PREFIX = "cid:"

    const val RING_MS = 45_000L
    const val NONCE_MS = RING_MS + 30_000L
    private const val MIN_RING_MS = RING_MS - 30_000L

    private const val TITLE_MAX = 65
    private const val BODY_MAX = 180

    private val UUID_PATTERN = Pattern.compile(
        "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}",
    )
    private val CONTROL_CHARS = Regex("[\\p{Cc}\\p{Cf}]+")
    private val WHITESPACE = Regex("\\s+")

    /** Phải khớp ANNOUNCEMENT_TARGET_PATHS trong packages/contracts/src/api/chat-social.ts. */
    val ALLOWED_ANNOUNCEMENT_PATHS: Set<String> = setOf(
        "/",
        "/luyen-tap-chung",
        "/hoi-thoai",
        "/ban-be",
        "/ho-so",
        "/cai-dat/quyen-rieng-tu",
        "/gop-y",
    )

    data class Announcement(
        val broadcastId: String,
        val consentId: String,
        val title: String,
        val body: String,
        val path: String,
    )

    data class CallInvite(
        val callId: String,
        val conversationId: String?,
        val consentId: String,
        val video: Boolean,
        val body: String,
        val answerLabel: String,
        val declineLabel: String,
        private val fromName: String?,
    ) {
        fun callerTitle(appName: String): String {
            if (!fromName.isNullOrBlank() && body.startsWith("$fromName ")) {
                return if (fromName == "?") appName else fromName
            }
            return body.trim().ifEmpty { appName }
        }

        fun isVietnamese(): Boolean = answerLabel == "Trả lời" && declineLabel == "Từ chối"
    }

    data class FormattedMessage(
        val senderName: String?,
        val line: String,
    )

    fun isUuid(value: String?): Boolean = value != null && UUID_PATTERN.matcher(value).matches()

    fun isAllowedAnnouncementPath(path: String?): Boolean =
        path != null && path in ALLOWED_ANNOUNCEMENT_PATHS

    private fun clean(raw: String?, max: Int): String {
        if (raw == null) return ""
        val normalized = raw.replace(CONTROL_CHARS, " ").replace(WHITESPACE, " ").trim()
        if (normalized.codePointCount(0, normalized.length) <= max) return normalized
        val end = normalized.offsetByCodePoints(0, max - 1)
        return normalized.substring(0, end) + "…"
    }

    fun parseAnnouncement(data: Map<String, String>): Announcement? {
        if (data["type"] != "announcement") return null
        val broadcastId = data["broadcastId"] ?: return null
        val consentId = data["consentId"] ?: return null
        val path = data["path"] ?: return null
        val body = clean(data["body"], BODY_MAX)
        if (!isUuid(broadcastId) || !isUuid(consentId) || !isAllowedAnnouncementPath(path) || body.isEmpty()) {
            return null
        }
        return Announcement(
            broadcastId = broadcastId,
            consentId = consentId,
            title = clean(data["title"], TITLE_MAX),
            body = body,
            path = path,
        )
    }

    fun parseCallInvite(data: Map<String, String>): CallInvite? {
        if (data["type"] != "call") return null
        val callId = data["callId"] ?: return null
        val consentId = data["consentId"] ?: return null
        val body = data["body"] ?: return null
        val answer = data["answerLabel"] ?: return null
        val decline = data["declineLabel"] ?: return null
        if (!isUuid(callId) || !isUuid(consentId)) return null
        val cid = data["cid"]?.takeIf(::isUuid)
        return CallInvite(
            callId = callId,
            conversationId = cid,
            consentId = consentId,
            video = data["callKind"] == "video",
            body = body,
            answerLabel = answer,
            declineLabel = decline,
            fromName = data["fromName"],
        )
    }

    fun endedCallId(data: Map<String, String>): String? {
        if (data["type"] != "call_end") return null
        return data["callId"]?.takeIf(::isUuid)
    }

    fun formatMessage(fromName: String?, body: String?): FormattedMessage {
        val safeBody = body ?: ""
        if (!fromName.isNullOrBlank() && fromName.trim() != "?" && body != null) {
            val previewPrefix = "$fromName: "
            if (body.startsWith(previewPrefix)) {
                return FormattedMessage(fromName, body.substring(previewPrefix.length))
            }
            when (body) {
                "Tin nhắn mới từ $fromName" -> return FormattedMessage(fromName, "Vừa nhắn cho bạn")
                "New message from $fromName" -> return FormattedMessage(fromName, "Sent you a message")
                "$fromName đã gửi ảnh" -> return FormattedMessage(fromName, "Vừa gửi bạn một tấm ảnh")
                "$fromName sent a photo" -> return FormattedMessage(fromName, "Sent you a photo")
                "$fromName đã gửi tin nhắn thoại" -> return FormattedMessage(fromName, "Vừa gửi bạn một tin nhắn thoại")
                "$fromName sent a voice message" -> return FormattedMessage(fromName, "Sent you a voice message")
            }
        }
        return FormattedMessage(null, safeBody)
    }

    fun remainingRingMs(sentTime: Long, now: Long): Long {
        if (sentTime <= 0L) return RING_MS
        return (sentTime + RING_MS - now).coerceIn(MIN_RING_MS, RING_MS)
    }

    fun announcementDeepLink(path: String): String =
        "becutit://app" + if (isAllowedAnnouncementPath(path)) path else "/"

    fun closedKey(callId: String): String = "closed:$callId"

    fun newNonce(): String {
        val bytes = ByteArray(16)
        SecureRandom().nextBytes(bytes)
        val sb = StringBuilder(32)
        for (b in bytes) sb.append(String.format("%02x", b.toInt() and 0xff))
        return sb.toString()
    }

    fun nonceEntry(nonce: String, expiresAt: Long): String = "$expiresAt:$nonce"

    fun nonceExpired(entry: String, now: Long): Boolean {
        val idx = entry.indexOf(':')
        if (idx <= 0) return true
        return entry.substring(0, idx).toLongOrNull()?.let { now > it } ?: true
    }

    fun nonceMatches(entry: String?, given: String?, now: Long): Boolean {
        if (entry == null || given == null || nonceExpired(entry, now)) return false
        val expected = entry.substring(entry.indexOf(':') + 1).toByteArray(Charsets.UTF_8)
        return MessageDigest.isEqual(expected, given.toByteArray(Charsets.UTF_8))
    }

    fun callRequestCode(callId: String, action: String): Int = "$action:$callId".hashCode()
}
