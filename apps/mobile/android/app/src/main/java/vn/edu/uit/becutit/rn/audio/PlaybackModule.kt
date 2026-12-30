package vn.edu.uit.becutit.rn.audio

import android.media.AudioAttributes
import java.net.URI
import vn.edu.uit.becutit.rn.BuildConfig
import android.media.MediaPlayer
import android.media.PlaybackParams
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.Locale

class PlaybackModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {
    private val main = Handler(Looper.getMainLooper())
    private val attributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()
    private var player: MediaPlayer? = null
    private var engine: TextToSpeech? = null
    private var ready = false
    private var waiting: (() -> Unit)? = null
    private var pending: Promise? = null
    private var timeout: Runnable? = null
    private var sequence = 0

    override fun getName() = "CuTitPlayback"

    private fun finish(error: String? = null) {
        val result = pending
        pending = null
        waiting = null
        timeout?.let { main.removeCallbacks(it) }
        timeout = null
        player?.release()
        player = null
        engine?.stop()
        if (error == null) result?.resolve(null)
        else result?.reject("E_PLAYBACK", error)
    }

    private fun begin(promise: Promise): Int {
        finish("interrupted")
        pending = promise
        val id = ++sequence
        timeout = Runnable { if (sequence == id) finish("timeout") }
            .also { main.postDelayed(it, 8000) }
        return id
    }

    private fun started() {
        timeout?.let { main.removeCallbacks(it) }
        timeout = null
    }

    private fun clampRate(rate: Double): Float =
        (if (rate.isFinite()) rate else 1.0).coerceIn(0.25, 4.0).toFloat()

    @ReactMethod
    fun play(url: String, rate: Double, promise: Promise) {
        if (url.isBlank() || url.any { it <= ' ' || it.code == 127 || it == '\\' }) {
            promise.reject("E_PLAYBACK", "invalid-audio-url")
            return
        }
        val source = runCatching { URI(url) }.getOrNull()
        val scheme = source?.scheme?.lowercase()
        val validPort = source != null && (source.port == -1 || source.port in 1..65535)
        if (source?.host.isNullOrBlank() || source?.userInfo != null || !validPort ||
            (scheme != "https" && !(BuildConfig.DEBUG && scheme == "http"))) {
            promise.reject("E_PLAYBACK", "invalid-audio-url")
            return
        }
        val safeRate = clampRate(rate)
        main.post {
            val id = begin(promise)
            try {
                val media = MediaPlayer()
                player = media
                media.setAudioAttributes(attributes)
                media.setOnPreparedListener {
                    if (player !== media) return@setOnPreparedListener
                    try {
                        media.playbackParams = PlaybackParams().setSpeed(safeRate).setPitch(1f)
                        media.start()
                        started()
                    } catch (_: Exception) {
                        finish("cannot-play")
                    }
                }
                media.setOnCompletionListener { if (player === media) finish() }
                media.setOnErrorListener { _, _, _ ->
                    if (player === media && sequence == id) finish("cannot-play")
                    true
                }
                media.setDataSource(url)
                media.prepareAsync()
            } catch (_: Exception) {
                finish("cannot-play")
            }
        }
    }

    @ReactMethod
    fun speak(text: String, rate: Double, promise: Promise) {
        speakWithLang(text, rate, "vi-VN", promise)
    }

    @ReactMethod
    fun speakWithLang(text: String, rate: Double, lang: String, promise: Promise) {
        if (text.length > 4000) {
            promise.reject("E_PLAYBACK", "text-too-long")
            return
        }
        val tag = if (lang == "en-US") "en-US" else "vi-VN"
        val safeRate = clampRate(rate)
        main.post {
            val id = begin(promise)
            val read = {
                val tts = engine
                if (tts == null || tts.setLanguage(Locale.forLanguageTag(tag)) < 0) {
                    finish(if (tag == "vi-VN") "no-vietnamese-voice" else "no-voice-available")
                } else {
                    tts.setAudioAttributes(attributes)
                    tts.setSpeechRate(safeRate)
                    if (tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, id.toString()) == TextToSpeech.ERROR) {
                        finish("cannot-speak")
                    }
                }
            }
            if (ready) {
                read()
            } else {
                waiting = read
                if (engine == null) initializeSpeech()
            }
        }
    }

    private fun initializeSpeech() {
        try {
            engine = TextToSpeech(context.applicationContext) { status ->
                main.post {
                    if (status != TextToSpeech.SUCCESS) {
                        engine?.shutdown()
                        engine = null
                        if (waiting != null) finish("no-vietnamese-voice")
                        return@post
                    }
                    ready = true
                    engine?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(id: String) {
                            main.post { if (id == sequence.toString()) started() }
                        }

                        override fun onDone(id: String) = completeSpeech(id, null)

                        @Deprecated("Android calls this overload on older engines")
                        override fun onError(id: String) = completeSpeech(id, "cannot-speak")

                        override fun onError(id: String, errorCode: Int) = completeSpeech(id, "cannot-speak")
                    })
                    val read = waiting
                    waiting = null
                    read?.invoke()
                }
            }
        } catch (_: Exception) {
            finish("no-vietnamese-voice")
        }
    }

    private fun completeSpeech(id: String, error: String?) {
        main.post { if (id == sequence.toString() && player == null) finish(error) }
    }

    @ReactMethod
    fun stop(promise: Promise) {
        main.post {
            finish("interrupted")
            sequence++
            promise.resolve(null)
        }
    }

    override fun invalidate() {
        main.post {
            finish("interrupted")
            engine?.shutdown()
            engine = null
            ready = false
        }
        super.invalidate()
    }
}
