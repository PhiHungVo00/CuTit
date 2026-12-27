package vn.edu.uit.becutit;

import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/** Phần thuần (test được trên JVM) của thông báo đẩy hàng loạt do chủ app soạn. */
public final class AnnouncementRules {
    public static final String CHANNEL_ID = "announcements";
    public static final String EXTRA_CONSENT = "announcementConsentId";
    public static final String TAG_PREFIX = "ann:";

    private static final int TITLE_MAX = 65;
    private static final int BODY_MAX = 180;
    private static final Pattern UUID = Pattern.compile("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");

    /** Phải khớp ANNOUNCEMENT_TARGET_PATHS trong packages/contracts/src/api/chat-social.ts. */
    private static final Set<String> ALLOWED_PATHS = Collections.unmodifiableSet(new HashSet<>(Arrays.asList(
            "/",
            "/luyen-tap-chung",
            "/hoi-thoai",
            "/ban-be",
            "/ho-so",
            "/cai-dat/quyen-rieng-tu",
            "/gop-y"
    )));

    public static final class Announcement {
        public final String broadcastId;
        public final String consentId;
        public final String title;
        public final String body;
        public final String path;

        private Announcement(String broadcastId, String consentId, String title, String body, String path) {
            this.broadcastId = broadcastId;
            this.consentId = consentId;
            this.title = title;
            this.body = body;
            this.path = path;
        }
    }

    private AnnouncementRules() {}

    public static boolean isAllowedPath(String path) {
        return path != null && ALLOWED_PATHS.contains(path);
    }

    private static boolean isUuid(String s) {
        return s != null && UUID.matcher(s).matches();
    }

    private static String clean(String raw, int max) {
        if (raw == null) return "";
        String s = raw.replaceAll("[\\p{Cc}\\p{Cf}]+", " ").replaceAll("\\s+", " ").trim();
        if (s.codePointCount(0, s.length()) <= max) return s;
        int end = s.offsetByCodePoints(0, max - 1);
        return s.substring(0, end) + "…";
    }

    /** Gói data FCM ⇒ thông báo hàng loạt; sai loại, thiếu trường hoặc path ngoài danh sách cố định ⇒ null. */
    public static Announcement parse(Map<String, String> data) {
        if (data == null || !"announcement".equals(data.get("type"))) return null;
        String broadcastId = data.get("broadcastId");
        String consentId = data.get("consentId");
        String path = data.get("path");
        String title = clean(data.get("title"), TITLE_MAX);
        String body = clean(data.get("body"), BODY_MAX);
        if (!isUuid(broadcastId) || !isUuid(consentId) || !isAllowedPath(path) || body.isEmpty()) return null;
        return new Announcement(broadcastId, consentId, title, body, path);
    }

    public static String tag(String broadcastId) {
        return TAG_PREFIX + broadcastId;
    }

    public static String deepLink(String path) {
        return "becutit://app" + (isAllowedPath(path) ? path : "/");
    }
}
