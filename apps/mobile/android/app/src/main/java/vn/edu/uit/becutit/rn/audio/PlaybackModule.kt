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
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.Locale
import kotlin.math.abs

class PlaybackModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {
    private val main = Handler(Looper.getMainLooper())
    private val attributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()
    private var player: MediaPlayer? = null
    private var prepared = false
    private var paused = false
    private var pauseRequested = false
    private var pendingSeekMs = -1
    private var seekTargetMs: Int? = null
    private var playbackRate = 1f
    private var rateApplied = false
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
        prepared = false
        paused = false
        pauseRequested = false
        pendingSeekMs = -1
        seekTargetMs = null
        playbackRate = 1f
        rateApplied = false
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

    private fun clampPositionMs(value: Double): Int =
        value.coerceIn(0.0, Int.MAX_VALUE.toDouble()).toInt()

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
            playbackRate = safeRate
            try {
                val media = MediaPlayer()
                player = media
                media.setAudioAttributes(attributes)
                media.setOnSeekCompleteListener {
                    if (player === media && sequence == id) {
                        seekTargetMs = null
                    }
                }
                media.setOnPreparedListener {
                    if (player !== media || sequence != id) return@setOnPreparedListener
                    try {
                        prepared = true
                        val duration = runCatching { media.duration }.getOrDefault(0)
                        if (pendingSeekMs >= 0) {
                            val target = if (duration > 0) pendingSeekMs.coerceAtMost(duration) else pendingSeekMs
                            pendingSeekMs = -1
                            seekTargetMs = target
                            media.seekTo(target)
                        }
                        if (pauseRequested) {
                            pauseRequested = false
                            paused = true
                            started()
                        } else {
                            // Setting playbackParams can auto-start on some Android versions; keep it on play/resume path.
                            media.playbackParams = PlaybackParams().setSpeed(playbackRate).setPitch(1f)
                            rateApplied = true
                            media.start()
                            paused = false
                            started()
                        }
                    } catch (_: Exception) {
                        finish("cannot-play")
                    }
                }
                media.setOnCompletionListener { if (player === media && sequence == id) finish() }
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
    fun pause(promise: Promise) {
        main.post {
            val media = player
            if (media == null) {
                promise.resolve(false)
                return@post
            }
            if (!prepared) {
                pauseRequested = true
                paused = true
                promise.resolve(true)
                return@post
            }
            if (paused) {
                promise.resolve(true)
                return@post
            }
            try {
                if (media.isPlaying) media.pause()
                paused = true
                promise.resolve(true)
            } catch (_: Exception) {
                promise.reject("E_PLAYBACK", "cannot-pause")
            }
        }
    }

    @ReactMethod
    fun resume(promise: Promise) {
        main.post {
            val media = player
            if (media == null) {
                promise.resolve(false)
                return@post
            }
            if (!prepared) {
                pauseRequested = false
                paused = false
                promise.resolve(true)
                return@post
            }
            try {
                if (!media.isPlaying) {
                    if (!rateApplied) {
                        media.playbackParams = PlaybackParams().setSpeed(playbackRate).setPitch(1f)
                        rateApplied = true
                    }
                    if (!media.isPlaying) media.start()
                }
                paused = false
                promise.resolve(true)
            } catch (_: Exception) {
                promise.reject("E_PLAYBACK", "cannot-play")
            }
        }
    }

    @ReactMethod
    fun seek(positionMs: Double, promise: Promise) {
        if (!positionMs.isFinite()) {
            promise.reject("E_PLAYBACK", "invalid-position")
            return
        }
        val requested = clampPositionMs(positionMs)
        main.post {
            val media = player
            if (media == null) {
                promise.resolve(null)
                return@post
            }
            if (!prepared) {
                pendingSeekMs = requested
                promise.resolve(requested.toDouble())
                return@post
            }
            try {
                val duration = runCatching { media.duration }.getOrDefault(0)
                val target = if (duration > 0) requested.coerceAtMost(duration) else requested
                seekTargetMs = target
                media.seekTo(target)
                promise.resolve(target.toDouble())
            } catch (_: Exception) {
                seekTargetMs = null
                promise.reject("E_PLAYBACK", "cannot-seek")
            }
        }
    }

    @ReactMethod
    fun getPosition(promise: Promise) {
        main.post {
            val media = player
            if (media == null) {
                promise.resolve(null)
                return@post
            }
            if (!prepared) {
                val map = Arguments.createMap().apply {
                    putDouble("positionMs", (if (pendingSeekMs >= 0) pendingSeekMs else 0).toDouble())
                    putDouble("durationMs", 0.0)
                    putString("state", if (pauseRequested) "paused" else "preparing")
                }
                promise.resolve(map)
                return@post
            }
            val actual = runCatching { media.currentPosition }.getOrDefault(0).coerceAtLeast(0)
            val pendingTarget = seekTargetMs
            val pos = if (pendingTarget != null) {
                if (abs(actual - pendingTarget) < 350) {
                    seekTargetMs = null
                    actual
                } else {
                    pendingTarget
                }
            } else {
                actual
            }
            val duration = runCatching { media.duration }.getOrDefault(0)
            val isPlaying = runCatching { media.isPlaying }.getOrDefault(false)
            val state = when {
                paused -> "paused"
                isPlaying -> "playing"
                else -> "paused"
            }
            val map = Arguments.createMap().apply {
                putDouble("positionMs", pos.toDouble())
                putDouble("durationMs", if (duration > 0) duration.toDouble() else 0.0)
                putString("state", state)
            }
            promise.resolve(map)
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
