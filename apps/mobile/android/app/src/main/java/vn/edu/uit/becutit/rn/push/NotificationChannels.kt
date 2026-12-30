package vn.edu.uit.becutit.rn.push

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build

/**
 * Bốn kênh thông báo khớp apps/gateway/src/services/push/payload.ts và bản Capacitor:
 * messages, calls, friends, announcements. Idempotent — gọi ở mỗi lần mở app và trước khi vẽ thông báo.
 */
object NotificationChannels {
    const val MESSAGES = "messages"
    const val CALLS = "calls"
    const val FRIENDS = "friends"
    const val ANNOUNCEMENTS = "announcements"

    fun ensure(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(NotificationManager::class.java) ?: return
        val vi = context.resources.configuration.locales.get(0)?.language == "vi"

        val messages = NotificationChannel(
            MESSAGES,
            if (vi) "Tin nhắn" else "Messages",
            NotificationManager.IMPORTANCE_DEFAULT,
        ).apply {
            description = if (vi) "Tin nhắn mới từ bạn bè và nhóm" else "New messages from friends and groups"
        }

        val calls = NotificationChannel(
            CALLS,
            if (vi) "Cuộc gọi" else "Calls",
            NotificationManager.IMPORTANCE_HIGH,
        ).apply {
            description = if (vi) "Cuộc gọi đến" else "Incoming calls"
            setSound(
                RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build(),
            )
            enableVibration(true)
            lockscreenVisibility = Notification.VISIBILITY_PRIVATE
        }

        val friends = NotificationChannel(
            FRIENDS,
            if (vi) "Bạn bè" else "Friends",
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = if (vi) "Lời mời kết bạn" else "Friend requests"
        }

        val announcements = NotificationChannel(
            ANNOUNCEMENTS,
            if (vi) "Tin từ Bé Cu Tít" else "Updates from Bé Cu Tít",
            NotificationManager.IMPORTANCE_DEFAULT,
        ).apply {
            description = if (vi) "Tin tức và thông báo chung từ Bé Cu Tít" else "News and announcements from Bé Cu Tít"
        }

        nm.createNotificationChannels(listOf(messages, calls, friends, announcements))
    }
}
