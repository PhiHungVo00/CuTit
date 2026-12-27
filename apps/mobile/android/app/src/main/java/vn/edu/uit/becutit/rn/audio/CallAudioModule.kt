package vn.edu.uit.becutit.rn.audio

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * Điều khiển đường ra âm thanh cuộc gọi (loa ngoài / tai nghe) qua AudioManager.
 * Giữ lại mode/trạng thái trước đó để trả về bình thường khi cuộc gọi kết thúc.
 */
class CallAudioModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {

    private val main = Handler(Looper.getMainLooper())
    private var savedMode: Int? = null
    private var savedSpeaker: Boolean? = null

    override fun getName() = "CuTitCallAudio"

    private fun audioManager(): AudioManager? =
        context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

    @ReactMethod
    fun setSpeaker(on: Boolean, promise: Promise) {
        main.post {
            try {
                val manager = audioManager()
                if (manager == null) {
                    promise.resolve(false)
                    return@post
                }
                if (savedMode == null) {
                    savedMode = manager.mode
                    @Suppress("DEPRECATION")
                    savedSpeaker = manager.isSpeakerphoneOn
                }
                manager.mode = AudioManager.MODE_IN_COMMUNICATION
                val applied = applySpeakerRoute(manager, on)
                promise.resolve(applied)
            } catch (_: Exception) {
                promise.resolve(false)
            }
        }
    }

    @ReactMethod
    fun restore(promise: Promise) {
        main.post {
            restoreInternal()
            promise.resolve(null)
        }
    }

    private fun applySpeakerRoute(manager: AudioManager, on: Boolean): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val devices = manager.availableCommunicationDevices
            val targetType = if (on) {
                AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
            } else {
                AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
            }
            val device = devices.firstOrNull { it.type == targetType }
            if (device != null) {
                return manager.setCommunicationDevice(device)
            }
            if (!on) {
                manager.clearCommunicationDevice()
                return true
            }
        }
        @Suppress("DEPRECATION")
        manager.isSpeakerphoneOn = on
        return true
    }

    private fun restoreInternal() {
        val manager = audioManager() ?: return
        val prevMode = savedMode
        val prevSpeaker = savedSpeaker
        savedMode = null
        savedSpeaker = null
        if (prevMode == null) return
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                manager.clearCommunicationDevice()
            } else if (prevSpeaker != null) {
                @Suppress("DEPRECATION")
                manager.isSpeakerphoneOn = prevSpeaker
            }
            manager.mode = prevMode
        }
    }

    override fun invalidate() {
        main.post { restoreInternal() }
        super.invalidate()
    }
}
