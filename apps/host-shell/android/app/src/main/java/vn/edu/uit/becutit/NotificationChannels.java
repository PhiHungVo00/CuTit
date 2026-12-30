package vn.edu.uit.becutit;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;

/**
 * Ba kênh thông báo của dự án 4 (spec mục 8.3). Tạo ở MỌI lần mở app (idempotent) và TRƯỚC khi có thông báo nào:
 * FCM gửi `channel_id` — kênh chưa tồn tại thì Android rơi về kênh mặc định, mất chuông/độ ưu tiên.
 * Id phải khớp packages/native/src/push.ts (PUSH_CHANNELS) và Gateway (apps/gateway/src/services/push/payload.ts).
 * Tên hiển thị theo ngôn ngữ máy ở lần tạo đầu; người dùng đổi trong Cài đặt hệ thống.
 */
public final class NotificationChannels {
    private NotificationChannels() {}

    public static void ensure(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) return;
        boolean vi = "vi".equals(ctx.getResources().getConfiguration().getLocales().get(0).getLanguage());

        // Tin nhắn: ưu tiên mặc định (tiếng báo ngắn)
        NotificationChannel messages = new NotificationChannel("messages", vi ? "Tin nhắn" : "Messages", NotificationManager.IMPORTANCE_DEFAULT);
        messages.setDescription(vi ? "Tin nhắn mới từ bạn bè và nhóm" : "New messages from friends and groups");

        // Cuộc gọi: ưu tiên cao, chuông; không hiện nội dung ở màn khóa nếu người dùng chưa cho phép
        NotificationChannel calls = new NotificationChannel("calls", vi ? "Cuộc gọi" : "Calls", NotificationManager.IMPORTANCE_HIGH);
        calls.setDescription(vi ? "Cuộc gọi đến" : "Incoming calls");
        Uri ring = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        calls.setSound(ring, new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build());
        calls.enableVibration(true);
        calls.setLockscreenVisibility(android.app.Notification.VISIBILITY_PRIVATE);

        // Bạn bè: ưu tiên thấp, không âm thanh
        NotificationChannel friends = new NotificationChannel("friends", vi ? "Bạn bè" : "Friends", NotificationManager.IMPORTANCE_LOW);
        friends.setDescription(vi ? "Lời mời kết bạn" : "Friend requests");

        // Thông báo hàng loạt do chủ app soạn: tách riêng, mặc định người dùng tự bật mới nhận
        NotificationChannel announcements = new NotificationChannel("announcements", vi ? "Tin từ Bé Cu Tít" : "Updates from Bé Cu Tít", NotificationManager.IMPORTANCE_DEFAULT);
        announcements.setDescription(vi ? "Tin tức và thông báo chung từ Bé Cu Tít" : "News and announcements from Bé Cu Tít");

        nm.createNotificationChannels(java.util.Arrays.asList(messages, calls, friends, announcements));
    }
}
