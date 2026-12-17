package vn.edu.uit.becutit.call;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.media.AudioManager;
import android.media.RingtoneManager;
import android.os.Build;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;

import androidx.core.app.NotificationCompat;

import java.util.Locale;

import vn.edu.uit.becutit.MainActivity;
import vn.edu.uit.becutit.NotificationChannels;
import vn.edu.uit.becutit.R;

/** Thông báo cuộc gọi đến bằng giao diện hệ thống, tự biến mất khi hết đổ chuông. */
final class IncomingCallNotification {
    private static final int ID = 0;

    private IncomingCallNotification() {}

    static synchronized void show(Context ctx, IncomingCallRules.Invite invite, long remainingMs) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null || invite.consentId == null) return;
        NotificationChannels.ensure(ctx);
        String nonce = CallNonces.issue(ctx, invite.callId);
        if (nonce == null) return; // lời mời đến trễ hoặc lặp lại sau khi đã xử lý
        PendingIntent answer = open(ctx, invite, IncomingCallRules.ACTION_ANSWER, nonce);
        PendingIntent decline = open(ctx, invite, IncomingCallRules.ACTION_DECLINE, nonce);
        String title = invite.callerTitle(ctx.getString(R.string.app_name));
        int green = ctx.getColor(R.color.call_answer);
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, "calls")
                .setSmallIcon(R.drawable.ic_stat_incoming_call)
                .setColor(green)
                .setContentTitle(title)
                .setContentText(callType(ctx, invite))
                .setContentIntent(answer)
                // Lời mời nền không chạy dịch vụ cuộc gọi hay mở toàn màn hình.
                // Dùng thông báo chuẩn: Android có thể từ chối CallStyle trong trường hợp này.
                .setLargeIcon(brandIcon(ctx))
                .addAction(android.R.drawable.ic_menu_close_clear_cancel,
                        label(invite.declineLabel, ctx.getColor(R.color.call_decline)), decline)
                .addAction(R.drawable.ic_stat_incoming_call, label(invite.answerLabel, green), answer)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setAutoCancel(true)
                .setOnlyAlertOnce(true)
                .setTimeoutAfter(remainingMs);
        // Android 8+ lấy chuông từ kênh; bản cũ hơn phải đặt trên từng thông báo
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            b.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), AudioManager.STREAM_RING)
                    .setDefaults(Notification.DEFAULT_VIBRATE);
        }
        nm.notify(IncomingCallRules.tag(invite.callId), ID, b.build());
    }

    private static String callType(Context ctx, IncomingCallRules.Invite invite) {
        String language = invite.labelLanguage();
        if (language != null) {
            Configuration config = new Configuration();
            config.setLocale(Locale.forLanguageTag(language));
            ctx = ctx.createConfigurationContext(config);
        }
        return ctx.getString(invite.video ? R.string.incoming_video : R.string.incoming_voice);
    }

    /** Hệ thống có thể đổi màu để bảo đảm độ tương phản. Tên nút vẫn đủ nghĩa nếu không có màu. */
    private static CharSequence label(String text, int color) {
        SpannableString value = new SpannableString(text);
        value.setSpan(new ForegroundColorSpan(color), 0, value.length(), Spanned.SPAN_INCLUSIVE_INCLUSIVE);
        return value;
    }

    /** Mipmap là PNG ở API 23–25 nhưng là adaptive icon XML từ API 26. */
    private static Bitmap brandIcon(Context ctx) {
        Drawable icon = ctx.getDrawable(R.mipmap.ic_launcher_round);
        if (icon == null) return null;
        int size = ctx.getResources().getDimensionPixelSize(android.R.dimen.notification_large_icon_height);
        Bitmap bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        icon.setBounds(0, 0, size, size);
        icon.draw(new Canvas(bitmap));
        return bitmap;
    }

    static synchronized void cancel(Context ctx, String callId) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm != null) nm.cancel(IncomingCallRules.tag(callId), ID);
    }

    /** Mở thẳng Activity (Android 12+ cấm nút thông báo đi vòng qua receiver rồi mới mở app). */
    private static PendingIntent open(Context ctx, IncomingCallRules.Invite invite, String action, String nonce) {
        Intent i = new Intent(ctx, MainActivity.class)
                .setAction(action)
                .putExtra(IncomingCallRules.EXTRA_CALL_ID, invite.callId)
                .putExtra(IncomingCallRules.EXTRA_CONSENT, invite.consentId)
                .putExtra(IncomingCallRules.EXTRA_CONVERSATION, invite.conversationId)
                .putExtra(IncomingCallRules.EXTRA_VIDEO, invite.video)
                .putExtra(IncomingCallRules.EXTRA_NONCE, nonce)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(ctx, IncomingCallRules.requestCode(invite.callId, action), i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
