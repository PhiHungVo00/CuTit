package vn.edu.uit.becutit.call;

import java.util.Map;
import java.util.regex.Pattern;

/** Phần thuần (test được trên JVM) của thông báo cuộc gọi đến — spec dự án 4 mục 8.4. */
final class IncomingCallRules {
    static final String ACTION_ANSWER = "vn.edu.uit.becutit.CALL_ANSWER";
    static final String ACTION_DECLINE = "vn.edu.uit.becutit.CALL_DECLINE";
    static final String EXTRA_CALL_ID = "callId";
    static final String EXTRA_VIDEO = "video";
    /** khớp thời gian người gọi chờ ở Gateway */
    static final long RING_MS = 45_000;

    /** TTL FCM của cuộc gọi là 30 giây: tin tới được thì còn ít nhất chừng này */
    private static final long MIN_MS = RING_MS - 30_000;

    private static final Pattern UUID = Pattern.compile("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");

    static final class Invite {
        final String callId;
        final boolean video;
        final String body;
        final String answerLabel;
        final String declineLabel;

        private Invite(String callId, boolean video, String body, String answerLabel, String declineLabel) {
            this.callId = callId;
            this.video = video;
            this.body = body;
            this.answerLabel = answerLabel;
            this.declineLabel = declineLabel;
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
        return new Invite(callId, "video".equals(data.get("callKind")), body, answer, decline);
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
