package vn.edu.uit.becutit.call;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Map;
import java.util.regex.Pattern;

/** Phần thuần (test được trên JVM) của thông báo cuộc gọi đến — spec dự án 4 mục 8.4. */
final class IncomingCallRules {
    static final String ACTION_ANSWER = "vn.edu.uit.becutit.CALL_ANSWER";
    static final String ACTION_DECLINE = "vn.edu.uit.becutit.CALL_DECLINE";
    static final String EXTRA_CALL_ID = "callId";
    static final String EXTRA_CONSENT = "consentId";
    static final String EXTRA_CONVERSATION = "conversationId";
    static final String EXTRA_VIDEO = "video";
    static final String EXTRA_NONCE = "nonce";
    /** khớp thời gian người gọi chờ ở Gateway */
    static final long RING_MS = 45_000;
    /** nonce sống lâu hơn thông báo một chút: bấm ở giây cuối rồi mở app nguội vẫn được nhận */
    static final long NONCE_MS = RING_MS + 30_000;

    /** TTL FCM của cuộc gọi là 30 giây: tin tới được thì còn ít nhất chừng này */
    private static final long MIN_MS = RING_MS - 30_000;

    private static final Pattern UUID = Pattern.compile("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");

    static final class Invite {
        final String callId;
        final String conversationId;
        final String consentId;
        final boolean video;
        final String body;
        final String answerLabel;
        final String declineLabel;

        private final String fromName;

        private Invite(String callId, boolean video, String body, String answerLabel, String declineLabel, String fromName, String conversationId, String consentId) {
            this.callId = callId;
            this.video = video;
            this.body = body;
            this.answerLabel = answerLabel;
            this.declineLabel = declineLabel;
            this.fromName = fromName;
            this.consentId = isId(consentId) ? consentId : null;
            this.conversationId = isId(conversationId) ? conversationId : null;
        }

        /** Gateway chưa gửi locale riêng, nhưng hai nhãn theo ngôn ngữ app (push/payload.ts).
         * Không đoán từ tên người gọi. Nếu Gateway đổi nhãn, dùng ngôn ngữ máy. */
        String labelLanguage() {
            if ("Trả lời".equals(answerLabel) && "Từ chối".equals(declineLabel)) return "vi";
            if ("Answer".equals(answerLabel) && "Decline".equals(declineLabel)) return "en";
            return null;
        }

        /** Chỉ tách tên nếu đã hiện trong nội dung cũ. Không lộ tên khi tin được ẩn danh. */
        String callerTitle(String appName) {
            if (fromName != null && !fromName.trim().isEmpty() && body.startsWith(fromName + " ")) {
                return "?".equals(fromName) ? appName : fromName;
            }
            return body.trim().isEmpty() ? appName : body;
        }
    }

    private IncomingCallRules() {}

    static boolean isId(String s) {
        return s != null && UUID.matcher(s).matches();
    }

    /** Gói data FCM ⇒ lời mời; không phải cuộc gọi hoặc thiếu chữ/id sai dạng ⇒ null. */
    static Invite parse(Map<String, String> data) {
        if (!"call".equals(data.get("type"))) return null;
        String callId = data.get("callId");
        String body = data.get("body");
        String answer = data.get("answerLabel");
        String decline = data.get("declineLabel");
        if (!isId(callId) || body == null || answer == null || decline == null) return null;
        return new Invite(callId, "video".equals(data.get("callKind")), body, answer, decline, data.get("fromName"), data.get("cid"), data.get("consentId"));
    }

    /** Tin FCM "cuộc gọi đã kết thúc" ⇒ callId cần thu thông báo; không phải ⇒ null. */
    static String endedCallId(Map<String, String> data) {
        if (!"call_end".equals(data.get("type"))) return null;
        String callId = data.get("callId");
        return isId(callId) ? callId : null;
    }

    static String closedKey(String callId) {
        return "closed:" + callId;
    }

    /** Gói hủy có thể đến trước lời mời. Dấu đóng dùng khóa riêng, không bao giờ là nonce của một nút. */
    static boolean canRing(Map<String, ?> states, String callId, long now) {
        Object closed = states.get(closedKey(callId));
        return !(closed instanceof String) || nonceExpired((String) closed, now);
    }

    /** Không gia hạn thông báo hay thay mã hành động khi cùng lời mời được chuyển hai lần. */
    static boolean canIssue(Map<String, ?> states, String callId, long now) {
        Object active = states.get(callId);
        return canRing(states, callId, now) && (!(active instanceof String) || nonceExpired((String) active, now));
    }

    /**
     * MainActivity exported (launcher + deep link) nên app khác biết callId có thể tự gửi intent Từ chối. Mỗi thông báo gắn
     * một nonce ngẫu nhiên vào PendingIntent; chỉ intent mang đúng nonce còn hạn mới được nhận.
     */
    static String newNonce() {
        byte[] b = new byte[16];
        new SecureRandom().nextBytes(b);
        StringBuilder s = new StringBuilder(32);
        for (byte x : b) s.append(String.format("%02x", x & 0xff));
        return s.toString();
    }

    static String nonceEntry(String nonce, long expiresAt) {
        return expiresAt + ":" + nonce;
    }

    static boolean nonceExpired(String entry, long now) {
        int i = entry.indexOf(':');
        if (i <= 0) return true;
        try {
            return now > Long.parseLong(entry.substring(0, i));
        } catch (NumberFormatException e) {
            return true;
        }
    }

    static boolean nonceMatches(String entry, String given, long now) {
        if (entry == null || given == null || nonceExpired(entry, now)) return false;
        byte[] expected = entry.substring(entry.indexOf(':') + 1).getBytes(StandardCharsets.UTF_8);
        return MessageDigest.isEqual(expected, given.getBytes(StandardCharsets.UTF_8));
    }

    /** Thời gian còn đổ chuông, tính từ lúc FCM gửi (0 = không rõ). Có sàn để đồng hồ máy lệch không làm mất cuộc gọi. */
    static long remainingMs(long sentTime, long now) {
        if (sentTime <= 0) return RING_MS;
        return Math.max(MIN_MS, Math.min(RING_MS, sentTime + RING_MS - now));
    }

    static String tag(String callId) {
        return "call:" + callId;
    }

    static int requestCode(String callId, String action) {
        return (action + ":" + callId).hashCode();
    }
}
