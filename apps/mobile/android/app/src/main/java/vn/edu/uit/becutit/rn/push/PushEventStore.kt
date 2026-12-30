package vn.edu.uit.becutit.rn.push

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.lang.ref.WeakReference

/**
 * Hàng đợi sự kiện push/cuộc gọi khi app mở nguội (trước khi JS đăng ký listener)
 * và cầu phát sự kiện về JS khi ReactContext đang chạy.
 */
object PushEventStore {
    const val EVENT_TOKEN = "cutit:pushToken"
    const val EVENT_RECEIVED = "cutit:pushReceived"
    const val EVENT_OPEN = "cutit:pushOpen"
    const val EVENT_CALL_ACTION = "cutit:callAction"

    @Volatile
    var appVisible: Boolean = false

    private var contextRef: WeakReference<ReactApplicationContext>? = null
    private val lock = Any()
    private val pendingOpens = mutableListOf<Map<String, String>>()
    private val pendingCallActions = mutableListOf<CallActionPayload>()

    data class CallActionPayload(
        val action: String,
        val callId: String,
        val consentId: String,
        val conversationId: String?,
        val video: Boolean,
    )

    fun attachContext(context: ReactApplicationContext) {
        contextRef = WeakReference(context)
    }

    fun emitToken(token: String) {
        emit(EVENT_TOKEN, Arguments.createMap().apply { putString("token", token) })
    }

    fun emitReceived(data: Map<String, String>) {
        emit(EVENT_RECEIVED, mapToWritable(data))
    }

    fun queueOrEmitOpen(data: Map<String, String>) {
        val ctx = activeContext()
        if (ctx != null) {
            emitTo(ctx, EVENT_OPEN, mapToWritable(data))
        } else {
            synchronized(lock) {
                pendingOpens.add(data)
            }
        }
    }

    fun queueOrEmitCallAction(payload: CallActionPayload) {
        val ctx = activeContext()
        if (ctx != null) {
            emitTo(ctx, EVENT_CALL_ACTION, callActionToWritable(payload))
        } else {
            synchronized(lock) {
                pendingCallActions.add(payload)
            }
        }
    }

    fun consumePending(): WritableMap {
        val opens: List<Map<String, String>>
        val calls: List<CallActionPayload>
        synchronized(lock) {
            opens = pendingOpens.toList()
            calls = pendingCallActions.toList()
            pendingOpens.clear()
            pendingCallActions.clear()
        }
        return Arguments.createMap().apply {
            putArray("opens", Arguments.createArray().apply {
                for (open in opens) pushMap(mapToWritable(open))
            })
            putArray("callActions", Arguments.createArray().apply {
                for (call in calls) pushMap(callActionToWritable(call))
            })
        }
    }

    private fun activeContext(): ReactApplicationContext? {
        val ctx = contextRef?.get() ?: return null
        return if (ctx.hasActiveReactInstance()) ctx else null
    }

    private fun emit(event: String, params: WritableMap) {
        val ctx = activeContext() ?: return
        emitTo(ctx, event, params)
    }

    private fun emitTo(ctx: ReactApplicationContext, event: String, params: WritableMap) {
        runCatching {
            ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit(event, params)
        }
    }

    private fun mapToWritable(data: Map<String, String>): WritableMap =
        Arguments.createMap().apply {
            for ((k, v) in data) putString(k, v)
        }

    private fun callActionToWritable(p: CallActionPayload): WritableMap =
        Arguments.createMap().apply {
            putString("action", p.action)
            putString("callId", p.callId)
            putString("consentId", p.consentId)
            if (p.conversationId != null) putString("conversationId", p.conversationId)
            putBoolean("video", p.video)
        }
}
