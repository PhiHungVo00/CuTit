package vn.edu.uit.becutit.rn.study

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.TimePickerDialog
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.text.format.DateFormat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.uimanager.ViewManager
import java.util.concurrent.atomic.AtomicBoolean

private const val CHANNEL = "study-reminders"
private const val MAX_TITLE_LEN = 120
private const val MAX_BODY_LEN = 240
private const val MAX_SCHEDULE_AHEAD_MS = 30L * 24L * 60L * 60L * 1000L
private val reminderIds = 7001..7007

private fun reminderIntent(context: Context, id: Int) =
    Intent(context, StudyReminderReceiver::class.java).putExtra("id", id)

class StudyReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getIntExtra("id", 0)
        val title = intent.getStringExtra("title")?.trim()?.take(MAX_TITLE_LEN)?.ifEmpty { null } ?: return
        val body = intent.getStringExtra("body")?.trim()?.take(MAX_BODY_LEN)?.ifEmpty { null } ?: return
        if (id !in reminderIds || !NotificationManagerCompat.from(context).areNotificationsEnabled()) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL, "Bé Cu Tít", NotificationManager.IMPORTANCE_DEFAULT),
            )
        }
        val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
            addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        } ?: return
        val action = PendingIntent.getActivity(
            context,
            0,
            launch,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(body)
            .setContentIntent(action)
            .setAutoCancel(true)
            .build()
        manager.notify(id, notification)
    }
}

class StudyRemindersPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
        listOf(StudyRemindersModule(reactContext))

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

private class StudyRemindersModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {
    private var activeDialog: TimePickerDialog? = null
    private var pickerOpen = false

    override fun getName() = "CuTitStudyReminders"

    @ReactMethod
    fun notificationsAllowed(promise: Promise) {
        promise.resolve(NotificationManagerCompat.from(context).areNotificationsEnabled())
    }

    @ReactMethod
    fun pickTime(hour: Int, minute: Int, promise: Promise) {
        val activity = context.currentActivity
        if (activity == null || activity.isFinishing || activity.isDestroyed) {
            promise.reject("E_NO_ACTIVITY", "No active activity")
            return
        }
        UiThreadUtil.runOnUiThread {
            if (activity.isFinishing || activity.isDestroyed) {
                promise.reject("E_NO_ACTIVITY", "No active activity")
                return@runOnUiThread
            }
            if (pickerOpen) {
                promise.reject("E_BUSY", "Time picker already open")
                return@runOnUiThread
            }
            pickerOpen = true
            val settled = AtomicBoolean(false)
            val initialHour = hour.coerceIn(7, 21)
            val initialMinute = minute.coerceIn(0, 59)
            val cleanup = {
                activeDialog = null
                pickerOpen = false
            }
            try {
                val dialog = TimePickerDialog(
                    activity,
                    { _, selectedHour, selectedMinute ->
                        if (settled.compareAndSet(false, true)) {
                            cleanup()
                            val result = Arguments.createMap().apply {
                                putInt("hour", selectedHour)
                                putInt("minute", selectedMinute)
                            }
                            promise.resolve(result)
                        }
                    },
                    initialHour,
                    initialMinute,
                    DateFormat.is24HourFormat(activity),
                )
                dialog.setOnCancelListener {
                    if (settled.compareAndSet(false, true)) {
                        cleanup()
                        promise.resolve(null)
                    }
                }
                dialog.setOnDismissListener {
                    if (settled.compareAndSet(false, true)) {
                        cleanup()
                        promise.resolve(null)
                    }
                }
                activeDialog = dialog
                dialog.show()
            } catch (error: Exception) {
                if (settled.compareAndSet(false, true)) {
                    cleanup()
                    promise.reject("E_TIME_PICKER", error)
                }
            }
        }
    }

    override fun invalidate() {
        UiThreadUtil.runOnUiThread {
            activeDialog?.dismiss()
            activeDialog = null
            pickerOpen = false
        }
        super.invalidate()
    }

    @ReactMethod
    fun schedule(entries: ReadableArray, promise: Promise) {
        val alarms = context.getSystemService(AlarmManager::class.java)
        val notifications = context.getSystemService(NotificationManager::class.java)
        if (alarms == null || notifications == null) {
            promise.reject("E_REMINDER", "Notification services unavailable")
            return
        }
        try {
            for (id in reminderIds) {
                PendingIntent.getBroadcast(context, id, reminderIntent(context, id),
                    PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE)?.let {
                    alarms.cancel(it)
                    it.cancel()
                }
                notifications.cancel(id)
            }
            val now = System.currentTimeMillis()
            var slot = 0
            for (index in 0 until entries.size()) {
                if (slot >= reminderIds.count()) break
                val entry = entries.getMap(index) ?: continue
                val title = entry.getString("title")?.trim()?.take(MAX_TITLE_LEN)?.ifEmpty { null } ?: continue
                val body = entry.getString("body")?.trim()?.take(MAX_BODY_LEN)?.ifEmpty { null } ?: continue
                val rawAt = entry.getDouble("at")
                if (!rawAt.isFinite()) continue
                val at = rawAt.toLong()
                if (at <= now || at > now + MAX_SCHEDULE_AHEAD_MS) continue
                val id = reminderIds.first + slot++
                val intent = reminderIntent(context, id)
                    .putExtra("title", title)
                    .putExtra("body", body)
                val pending = PendingIntent.getBroadcast(
                    context,
                    id,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                )
                alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
            }
            promise.resolve(null)
        } catch (error: Exception) {
            promise.reject("E_REMINDER", error)
        }
    }
}
