package vn.edu.uit.becutit.rn.push

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.PermissionAwareActivity
import com.facebook.react.modules.core.PermissionListener
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging

/**
 * Cầu nối native Kotlin cho thông báo đẩy FCM + đồng ý riêng + quyền + mở đúng màn từ intent.
 * Khi thiếu google-services.json: FirebaseApp.getApps(context) rỗng ⇒ isConfigured() = false,
 * register()/unregister() là no-op an toàn, không bao giờ ném IllegalStateException hay làm sập app.
 */
class PushModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context), PermissionListener {

    private var permissionPromise: Promise? = null
    private val prefs by lazy { context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE) }

    init {
        PushEventStore.attachContext(context)
    }

    override fun getName() = "CuTitPush"

    @ReactMethod
    fun isConfigured(promise: Promise) {
        promise.resolve(isFirebaseConfigured(context))
    }

    @ReactMethod
    fun getPermissionStatus(promise: Promise) {
        promise.resolve(currentPermissionStatus())
    }

    @ReactMethod
    fun requestPermission(promise: Promise) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            promise.resolve(NotificationManagerCompat.from(context).areNotificationsEnabled())
            return
        }
        val granted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.POST_NOTIFICATIONS,
        ) == PackageManager.PERMISSION_GRANTED
        if (granted) {
            promise.resolve(true)
            return
        }
        val activity = context.currentActivity as? PermissionAwareActivity
        if (activity == null) {
            promise.resolve(false)
            return
        }
        if (permissionPromise != null) {
            promise.reject("E_BUSY", "Permission request already in progress")
            return
        }
        permissionPromise = promise
        prefs.edit().putBoolean(KEY_ASKED_PERMISSION, true).apply()
        runCatching {
            activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQ_NOTIFICATIONS, this)
        }.onFailure {
            permissionPromise = null
            promise.resolve(false)
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<String>,
        grantResults: IntArray,
    ): Boolean {
        if (requestCode != REQ_NOTIFICATIONS) return false
        val p = permissionPromise
        permissionPromise = null
        val granted = grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
        p?.resolve(granted)
        return true
    }

    @ReactMethod
    fun openAppSettings(promise: Promise) {
        runCatching {
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            } else {
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
                    .setData(Uri.fromParts("package", context.packageName, null))
            }.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            promise.resolve(true)
        }.onFailure {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun register(promise: Promise) {
        if (!isFirebaseConfigured(context) || !NotificationManagerCompat.from(context).areNotificationsEnabled()) {
            promise.resolve(null)
            return
        }
        NotificationChannels.ensure(context)
        runCatching {
            FirebaseMessaging.getInstance().token
                .addOnSuccessListener { token ->
                    if (!token.isNullOrBlank()) {
                        PushEventStore.emitToken(token)
                        promise.resolve(token)
                    } else {
                        promise.resolve(null)
                    }
                }
                .addOnFailureListener {
                    promise.resolve(null)
                }
        }.onFailure {
            promise.resolve(null)
        }
    }

    @ReactMethod
    fun unregister(promise: Promise) {
        if (!isFirebaseConfigured(context)) {
            promise.resolve(null)
            return
        }
        runCatching {
            FirebaseMessaging.getInstance().deleteToken()
                .addOnCompleteListener { promise.resolve(null) }
        }.onFailure {
            promise.resolve(null)
        }
    }

    @ReactMethod
    fun readConsent(owner: String, promise: Promise) {
        promise.resolve(
            Arguments.createMap().apply {
                putString("consentId", PushConsentStore.readSocial(context, owner))
                putBoolean("hasRecord", PushConsentStore.hasSocialRecord(context))
                putArray("pending", jsonArrayToWritable(PushConsentStore.pendingSocial(context, owner)))
            },
        )
    }

    @ReactMethod
    fun grantConsent(owner: String, promise: Promise) {
        if (owner.isBlank()) {
            promise.reject("E_OWNER", "Missing account")
            return
        }
        runCatching {
            promise.resolve(PushConsentStore.grantSocial(context, owner))
        }.onFailure {
            promise.reject("E_CONSENT", "Cannot save notification preference")
        }
    }

    @ReactMethod
    fun revokeConsent(promise: Promise) {
        PushConsentStore.revokeSocial(context)
        promise.resolve(null)
    }

    @ReactMethod
    fun confirmRevocation(owner: String, consentId: String, promise: Promise) {
        PushConsentStore.clearSocialPending(context, owner, consentId)
        promise.resolve(null)
    }

    @ReactMethod
    fun readAnnouncementConsent(owner: String, promise: Promise) {
        promise.resolve(
            Arguments.createMap().apply {
                putString("consentId", PushConsentStore.readAnnouncement(context, owner))
                putBoolean("hasRecord", PushConsentStore.hasAnnouncementRecord(context))
                putArray("pending", jsonArrayToWritable(PushConsentStore.pendingAnnouncement(context, owner)))
            },
        )
    }

    @ReactMethod
    fun grantAnnouncementConsent(owner: String, promise: Promise) {
        if (owner.isBlank()) {
            promise.reject("E_OWNER", "Missing account")
            return
        }
        runCatching {
            promise.resolve(PushConsentStore.grantAnnouncement(context, owner))
        }.onFailure {
            promise.reject("E_CONSENT", "Cannot save announcement preference")
        }
    }

    @ReactMethod
    fun revokeAnnouncementConsent(promise: Promise) {
        PushConsentStore.revokeAnnouncement(context)
        promise.resolve(null)
    }

    @ReactMethod
    fun confirmAnnouncementRevocation(owner: String, consentId: String, promise: Promise) {
        PushConsentStore.clearAnnouncementPending(context, owner, consentId)
        promise.resolve(null)
    }

    @ReactMethod
    fun consumePendingEvents(promise: Promise) {
        promise.resolve(PushEventStore.consumePending())
    }

    @ReactMethod
    fun minimizeApp(promise: Promise) {
        val activity = context.currentActivity
        if (activity != null) {
            activity.runOnUiThread {
                runCatching { activity.moveTaskToBack(true) }
            }
        }
        promise.resolve(null)
    }

    @ReactMethod
    fun addListener(@Suppress("UNUSED_PARAMETER") eventName: String) = Unit

    @ReactMethod
    fun removeListeners(@Suppress("UNUSED_PARAMETER") count: Int) = Unit

    private fun currentPermissionStatus(): String {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return if (NotificationManagerCompat.from(context).areNotificationsEnabled()) "granted" else "denied"
        }
        val granted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.POST_NOTIFICATIONS,
        ) == PackageManager.PERMISSION_GRANTED
        if (granted && NotificationManagerCompat.from(context).areNotificationsEnabled()) return "granted"
        if (granted) return "denied"
        val activity = context.currentActivity
        val asked = prefs.getBoolean(KEY_ASKED_PERMISSION, false)
        if (!asked) return "prompt"
        if (activity != null && activity.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
            return "prompt"
        }
        return "denied"
    }

    private fun jsonArrayToWritable(array: org.json.JSONArray) =
        Arguments.createArray().apply {
            for (i in 0 until array.length()) {
                pushString(array.optString(i))
            }
        }

    companion object {
        private const val PREFS_NAME = "becutit.rn.pushPrefs"
        private const val KEY_ASKED_PERMISSION = "askedPostNotifications"
        private const val REQ_NOTIFICATIONS = 5201

        fun isFirebaseConfigured(context: Context): Boolean = runCatching {
            FirebaseApp.getApps(context).isNotEmpty()
        }.getOrDefault(false)

        fun dropCallAction(intent: Intent?) {
            if (intent == null) return
            if (intent.action == PushRules.ACTION_ANSWER || intent.action == PushRules.ACTION_DECLINE) {
                intent.action = Intent.ACTION_MAIN
                intent.removeExtra(PushRules.EXTRA_CALL_ID)
                intent.removeExtra(PushRules.EXTRA_CONSENT)
                intent.removeExtra(PushRules.EXTRA_CONVERSATION)
                intent.removeExtra(PushRules.EXTRA_VIDEO)
                intent.removeExtra(PushRules.EXTRA_NONCE)
            }
        }

        /**
         * Lọc intent hết hạn/thu hồi đồng ý trước khi React Native xử lý deep link;
         * đồng thời chuyển hành động Trả lời/Từ chối cuộc gọi có nonce hợp lệ về PushEventStore.
         */
        fun handleLaunchIntent(context: Context, intent: Intent?) {
            if (intent == null) return
            if (intent.hasExtra(PushRules.EXTRA_PUSH_CONSENT) &&
                !PushConsentStore.acceptsSocial(context, intent.getStringExtra(PushRules.EXTRA_PUSH_CONSENT))
            ) {
                intent.data = null
                intent.action = Intent.ACTION_MAIN
                return
            }
            if (intent.hasExtra(PushRules.EXTRA_ANNOUNCEMENT_CONSENT) &&
                !PushConsentStore.acceptsAnnouncement(context, intent.getStringExtra(PushRules.EXTRA_ANNOUNCEMENT_CONSENT))
            ) {
                intent.data = null
                intent.action = Intent.ACTION_MAIN
                return
            }
            val action = intent.action
            if (action == PushRules.ACTION_ANSWER || action == PushRules.ACTION_DECLINE) {
                val callId = intent.getStringExtra(PushRules.EXTRA_CALL_ID)
                val consentId = intent.getStringExtra(PushRules.EXTRA_CONSENT)
                val nonce = intent.getStringExtra(PushRules.EXTRA_NONCE)
                val cid = intent.getStringExtra(PushRules.EXTRA_CONVERSATION)
                val video = intent.getBooleanExtra(PushRules.EXTRA_VIDEO, false)
                dropCallAction(intent)
                if (!PushRules.isUuid(callId) || !PushConsentStore.acceptsSocial(context, consentId)) return
                if (!PushConsentStore.consumeCallNonce(context, callId!!, nonce)) return
                CuTitFirebaseMessagingService.cancelCallNotification(context, callId)
                PushEventStore.queueOrEmitCallAction(
                    PushEventStore.CallActionPayload(
                        action = if (action == PushRules.ACTION_ANSWER) "answer" else "decline",
                        callId = callId,
                        consentId = consentId!!,
                        conversationId = cid?.takeIf(PushRules::isUuid),
                        video = video,
                    ),
                )
                return
            }
            // Nếu là thông báo đã chạm khi app đóng/nền (có extra pushConsentId hoặc announcementConsentId)
            val data = intent.data
            if (data != null && data.scheme == "becutit") {
                val host = data.host?.lowercase()
                val seg = data.path?.trim('/') ?: ""
                val isAnnouncement = intent.hasExtra(PushRules.EXTRA_ANNOUNCEMENT_CONSENT)
                if (isAnnouncement && host == "app") {
                    val path = if (seg.isEmpty()) "/" else "/$seg"
                    if (PushRules.isAllowedAnnouncementPath(path)) {
                        PushEventStore.queueOrEmitOpen(mapOf("type" to "announcement", "path" to path))
                        intent.data = null
                    }
                } else if (intent.hasExtra(PushRules.EXTRA_PUSH_CONSENT)) {
                    when (host) {
                        "chat" -> if (PushRules.isUuid(seg)) {
                            PushEventStore.queueOrEmitOpen(mapOf("type" to "msg", "cid" to seg.lowercase()))
                            intent.data = null
                        }
                        "app" -> {
                            val type = if (seg == "gop-y") "feedback" else if (seg == "ban-be") "friend" else null
                            if (type != null) {
                                PushEventStore.queueOrEmitOpen(mapOf("type" to type))
                                intent.data = null
                            }
                        }
                    }
                }
            }
        }
    }
}
