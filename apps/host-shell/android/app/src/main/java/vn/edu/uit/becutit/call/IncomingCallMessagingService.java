package vn.edu.uit.becutit.call;

import androidx.annotation.NonNull;

import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;

/**
 * Thay service FCM của plugin push (gỡ trong manifest). Gọi `super` trước để token và sự kiện JS giữ nguyên; tin cuộc gọi
 * là tin chỉ-dữ-liệu nên app tự vẽ thông báo, kể cả khi đã tắt.
 */
public class IncomingCallMessagingService extends MessagingService {
    @Override
    public void onMessageReceived(@NonNull RemoteMessage message) {
        super.onMessageReceived(message);
        String ended = IncomingCallRules.endedCallId(message.getData());
        if (ended != null) {
            // người gọi gác máy / cuộc gọi hết trước khi thông báo tự hết hạn
            IncomingCallNotification.cancel(this, ended);
            CallNonces.forget(this, ended);
            return;
        }
        IncomingCallRules.Invite invite = IncomingCallRules.parse(message.getData());
        if (invite == null) return;
        long left = IncomingCallRules.remainingMs(message.getSentTime(), System.currentTimeMillis());
        IncomingCallNotification.show(this, invite, left);
    }
}
