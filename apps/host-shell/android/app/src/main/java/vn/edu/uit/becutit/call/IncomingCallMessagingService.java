package vn.edu.uit.becutit.call;

import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.net.Uri;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;

import vn.edu.uit.becutit.MainActivity;
import vn.edu.uit.becutit.NotificationChannels;
import vn.edu.uit.becutit.PushConsent;
import vn.edu.uit.becutit.R;

import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;

/**
 * Thay service FCM của plugin push (gỡ trong manifest). Kiểm sự đồng ý trước khi chuyển cho JS; tin cuộc gọi
 * là tin chỉ-dữ-liệu nên app tự vẽ thông báo, kể cả khi đã tắt.
 */
public class IncomingCallMessagingService extends MessagingService {
    @Override
    public void onMessageReceived(@NonNull RemoteMessage message) {
        String ended = IncomingCallRules.endedCallId(message.getData());
        if (ended != null) {
            // Đánh dấu đóng trước: lời mời đồng thời hoặc đến muộn không thể dựng lại sau thao tác hủy.
            CallNonces.close(this, ended);
            IncomingCallNotification.cancel(this, ended);
            return;
        }
        synchronized (PushConsent.class) {
            // Mã cũ có thể còn trong hàng đợi FCM khi người dùng tắt mạng rồi tắt thông báo/đổi tài khoản.
            String id = message.getData().get("consentId");
            if (!PushConsent.accepts(this, id)) return;
            if ("msg".equals(message.getData().get("type"))) {
                if (MainActivity.isVisible()) super.onMessageReceived(message);
                else showMessage(message, id);
                return;
            }
            if (!"call".equals(message.getData().get("type"))) {
                super.onMessageReceived(message);
                return;
            }
            // Mời gọi có nút Android riêng. Không giữ thêm bản sao JS có thể hiện sau
            // khi trả lời, sau lệnh hủy hoặc sau khi tài khoản đổi.
            IncomingCallRules.Invite invite = IncomingCallRules.parse(message.getData());
            if (invite == null) return;
            long left = IncomingCallRules.remainingMs(message.getSentTime(), System.currentTimeMillis());
            IncomingCallNotification.show(this, invite, left);
        }
    }

    private void showMessage(RemoteMessage message, String consentId) {
        String cid = message.getData().get("cid");
        if (!IncomingCallRules.isId(cid)) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannels.ensure(this);
        Intent open = new Intent(this, MainActivity.class).setAction(Intent.ACTION_VIEW)
                .setData(Uri.parse("becutit://chat/" + cid))
                .putExtra("pushConsentId", consentId)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent action = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationMessage copy = NotificationMessage.format(
                message.getData().get("fromName"), message.getData().get("body"));
        NotificationCompat.Builder b = new NotificationCompat.Builder(this, "messages")
                .setSmallIcon(R.drawable.ic_stat_message)
                .setColor(getColor(R.color.call_answer))
                .setLargeIcon(NotificationBadge.draw(this, copy.senderName))
                .setContentTitle(copy.senderName == null ? getString(R.string.app_name) : copy.senderName)
                .setContentText(copy.line)
                .setContentIntent(action)
                .setAutoCancel(true)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE);
        try {
            nm.notify("cid:" + cid, 0, b.build());
        } catch (SecurityException denied) {
            // Quyền vừa bị rút: không hiện và không yêu cầu lại.
        }
    }
}
