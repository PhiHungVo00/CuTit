package vn.edu.uit.becutit.rn.push

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import vn.edu.uit.becutit.rn.MainActivity
import vn.edu.uit.becutit.rn.R

/**
 * Service FCM của app React Native (khớp IncomingCallMessagingService.java bên Capacitor).
 * Kiểm đồng ý ở phía native trước khi vẽ thông báo hoặc chuyển về JS;
 * hỗ trợ tin nhắn, cuộc gọi đến/kết thúc, bạn bè, phản hồi và thông báo hàng loạt.
 */
class CuTitFirebaseMessagingService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        // Không bao giờ lưu token FCM xuống đĩa; chỉ chuyển về JS nếu đang có đồng ý.
        if (PushConsentStore.hasAnyConsent(this) && token.isNotBlank()) {
            PushEventStore.emitToken(token)
        }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val data = message.data
        val ended = PushRules.endedCallId(data)
        if (ended != null) {
            PushConsentStore.closeCall(this, ended)
            cancelCallNotification(this, ended)
            return
        }
        synchronized(PushConsentStore) {
            when (data["type"]) {
                "announcement" -> handleAnnouncement(data)
                "msg" -> handleSocialMessage(data)
                "call" -> handleCallInvite(data, message.sentTime)
                "friend", "feedback" -> handleSimpleSocial(data)
                else -> {
                    val consentId = data["consentId"]
                    if (PushConsentStore.acceptsSocial(this, consentId) && PushEventStore.appVisible) {
                        PushEventStore.emitReceived(data)
                    }
                }
            }
        }
    }

    private fun handleAnnouncement(data: Map<String, String>) {
        val consentId = data["consentId"]
        if (!PushConsentStore.acceptsAnnouncement(this, consentId)) return
        val ann = PushRules.parseAnnouncement(data) ?: return
        if (PushEventStore.appVisible) {
            PushEventStore.emitReceived(
                mapOf(
                    "type" to "announcement",
                    "broadcastId" to ann.broadcastId,
                    "path" to ann.path,
                    "title" to ann.title,
                    "body" to ann.body,
                ),
            )
            return
        }
        val nm = getSystemService(NotificationManager::class.java) ?: return
        NotificationChannels.ensure(this)
        val open = Intent(this, MainActivity::class.java)
            .setAction(Intent.ACTION_VIEW)
            .setData(Uri.parse(PushRules.announcementDeepLink(ann.path)))
            .putExtra(PushRules.EXTRA_ANNOUNCEMENT_CONSENT, ann.consentId)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
        val pending = PendingIntent.getActivity(
            this,
            ann.broadcastId.hashCode(),
            open,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(this, NotificationChannels.ANNOUNCEMENTS)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(ann.title.ifEmpty { getString(R.string.app_name) })
            .setContentText(ann.body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(ann.body))
            .setContentIntent(pending)
            .setAutoCancel(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .build()
        runCatching { nm.notify(PushRules.ANNOUNCEMENT_TAG_PREFIX + ann.broadcastId, 0, notification) }
    }

    private fun handleSocialMessage(data: Map<String, String>) {
        val consentId = data["consentId"] ?: return
        if (!PushConsentStore.acceptsSocial(this, consentId)) return
        val cid = data["cid"]
        if (!PushRules.isUuid(cid)) return
        val copy = PushRules.formatMessage(data["fromName"], data["body"])
        if (PushEventStore.appVisible) {
            PushEventStore.emitReceived(
                mapOf(
                    "type" to "msg",
                    "cid" to cid!!,
                    "title" to (copy.senderName ?: getString(R.string.app_name)),
                    "body" to copy.line,
                ),
            )
            return
        }
        val nm = getSystemService(NotificationManager::class.java) ?: return
        NotificationChannels.ensure(this)
        val open = Intent(this, MainActivity::class.java)
            .setAction(Intent.ACTION_VIEW)
            .setData(Uri.parse("becutit://chat/$cid"))
            .putExtra(PushRules.EXTRA_PUSH_CONSENT, consentId)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
        val pending = PendingIntent.getActivity(
            this,
            cid.hashCode(),
            open,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(this, NotificationChannels.MESSAGES)
            .setSmallIcon(android.R.drawable.ic_dialog_email)
            .setContentTitle(copy.senderName ?: getString(R.string.app_name))
            .setContentText(copy.line)
            .setContentIntent(pending)
            .setAutoCancel(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .build()
        runCatching { nm.notify(PushRules.MESSAGE_TAG_PREFIX + cid, 0, notification) }
    }

    private fun handleCallInvite(data: Map<String, String>, sentTime: Long) {
        val consentId = data["consentId"]
        if (!PushConsentStore.acceptsSocial(this, consentId)) return
        val invite = PushRules.parseCallInvite(data) ?: return
        val nm = getSystemService(NotificationManager::class.java) ?: return
        NotificationChannels.ensure(this)
        val nonce = PushConsentStore.issueCallNonce(this, invite.callId) ?: return
        val remainingMs = PushRules.remainingRingMs(sentTime, System.currentTimeMillis())
        val answer = callActionIntent(invite, PushRules.ACTION_ANSWER, nonce)
        val decline = callActionIntent(invite, PushRules.ACTION_DECLINE, nonce)
        val title = invite.callerTitle(getString(R.string.app_name))
        val text = if (invite.video) {
            if (invite.isVietnamese()) "Cuộc gọi video đến" else "Incoming video call"
        } else {
            if (invite.isVietnamese()) "Cuộc gọi thoại đến" else "Incoming voice call"
        }
        val builder = NotificationCompat.Builder(this, NotificationChannels.CALLS)
            .setSmallIcon(android.R.drawable.ic_menu_call)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(answer)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, invite.declineLabel, decline)
            .addAction(android.R.drawable.ic_menu_call, invite.answerLabel, answer)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .setTimeoutAfter(remainingMs)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            @Suppress("DEPRECATION")
            builder.setSound(
                RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
                AudioManager.STREAM_RING,
            ).setDefaults(Notification.DEFAULT_VIBRATE)
        }
        runCatching { nm.notify(PushRules.CALL_TAG_PREFIX + invite.callId, 0, builder.build()) }
    }

    private fun handleSimpleSocial(data: Map<String, String>) {
        val consentId = data["consentId"] ?: return
        if (!PushConsentStore.acceptsSocial(this, consentId)) return
        val type = data["type"] ?: return
        val path = if (type == "feedback") "/gop-y" else "/ban-be"
        val channel = if (type == "feedback") NotificationChannels.MESSAGES else NotificationChannels.FRIENDS
        val title = data["title"]?.trim()?.take(65)?.ifEmpty { null } ?: getString(R.string.app_name)
        val body = data["body"]?.trim()?.take(180).orEmpty()
        if (PushEventStore.appVisible) {
            PushEventStore.emitReceived(
                mapOf(
                    "type" to type,
                    "title" to title,
                    "body" to body,
                ),
            )
            return
        }
        val nm = getSystemService(NotificationManager::class.java) ?: return
        NotificationChannels.ensure(this)
        val open = Intent(this, MainActivity::class.java)
            .setAction(Intent.ACTION_VIEW)
            .setData(Uri.parse("becutit://app$path"))
            .putExtra(PushRules.EXTRA_PUSH_CONSENT, consentId)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
        val pending = PendingIntent.getActivity(
            this,
            type.hashCode(),
            open,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(this, channel)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(body)
            .setContentIntent(pending)
            .setAutoCancel(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .build()
        runCatching { nm.notify("social:$type", 0, notification) }
    }

    private fun callActionIntent(invite: PushRules.CallInvite, action: String, nonce: String): PendingIntent {
        val intent = Intent(this, MainActivity::class.java)
            .setAction(action)
            .putExtra(PushRules.EXTRA_CALL_ID, invite.callId)
            .putExtra(PushRules.EXTRA_CONSENT, invite.consentId)
            .putExtra(PushRules.EXTRA_CONVERSATION, invite.conversationId)
            .putExtra(PushRules.EXTRA_VIDEO, invite.video)
            .putExtra(PushRules.EXTRA_NONCE, nonce)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        return PendingIntent.getActivity(
            this,
            PushRules.callRequestCode(invite.callId, action),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    companion object {
        fun cancelCallNotification(context: Context, callId: String) {
            val nm = context.getSystemService(NotificationManager::class.java) ?: return
            nm.cancel(PushRules.CALL_TAG_PREFIX + callId, 0)
        }
    }
}
