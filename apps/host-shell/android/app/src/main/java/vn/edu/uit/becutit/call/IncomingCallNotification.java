package vn.edu.uit.becutit.call;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.media.RingtoneManager;
import android.os.Build;

import androidx.core.app.NotificationCompat;

import vn.edu.uit.becutit.MainActivity;
import vn.edu.uit.becutit.NotificationChannels;
import vn.edu.uit.becutit.R;

/** Thông báo "<tên> đang gọi" có nút Trả lời / Từ chối, tự biến mất khi hết đổ chuông. */
final class IncomingCallNotification {
    private static final int ID = 0;

    private IncomingCallNotification() {}

    static void show(Context ctx, IncomingCallRules.Invite invite, long remainingMs) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannels.ensure(ctx);
        String nonce = CallNonces.issue(ctx, invite.callId);
        PendingIntent answer = open(ctx, invite, IncomingCallRules.ACTION_ANSWER, nonce);
        PendingIntent decline = open(ctx, invite, IncomingCallRules.ACTION_DECLINE, nonce);
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, "calls")
                .setSmallIcon(ctx.getApplicationInfo().icon != 0 ? ctx.getApplicationInfo().icon : R.mipmap.ic_launcher)
                .setContentTitle(ctx.getString(R.string.app_name))
                .setContentText(invite.body)
                .setContentIntent(answer)
                .addAction(0, invite.declineLabel, decline)
                .addAction(0, invite.answerLabel, answer)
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

    static void cancel(Context ctx, String callId) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm != null) nm.cancel(IncomingCallRules.tag(callId), ID);
    }

    /** Mở thẳng Activity (Android 12+ cấm nút thông báo đi vòng qua receiver rồi mới mở app). */
    private static PendingIntent open(Context ctx, IncomingCallRules.Invite invite, String action, String nonce) {
        Intent i = new Intent(ctx, MainActivity.class)
                .setAction(action)
                .putExtra(IncomingCallRules.EXTRA_CALL_ID, invite.callId)
                .putExtra(IncomingCallRules.EXTRA_VIDEO, invite.video)
                .putExtra(IncomingCallRules.EXTRA_NONCE, nonce)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(ctx, IncomingCallRules.requestCode(invite.callId, action), i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
