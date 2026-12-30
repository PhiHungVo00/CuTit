package vn.edu.uit.becutit.rn.audio

import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.SoundPool
import android.os.Handler
import android.os.Looper
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class AudioEffectsModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {

    private val main = Handler(Looper.getMainLooper())
    private var musicPlayer: MediaPlayer? = null
    private var currentTrack: String? = null
    private var currentVolume: Float = 0.35f
    private var musicEnabled = false
    private var ducked = false
    @Volatile private var invalidated = false

    private val sfxIds = mutableMapOf<String, Int>()
    private val soundPool = lazy {
        val attrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_GAME)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        SoundPool.Builder()
            .setMaxStreams(4)
            .setAudioAttributes(attrs)
            .build()
            .also { pool ->
                pool.setOnLoadCompleteListener { sp, sampleId, status ->
                    if (!invalidated && status == 0) {
                        runCatching { sp.play(sampleId, 0.7f, 0.7f, 1, 0, 1f) }
                    }
                }
            }
    }

    override fun getName() = "CuTitAudioEffects"

    private fun rawResId(name: String): Int {
        val safe = name.lowercase().replace('-', '_')
        if (!SAFE_RES_NAME.matches(safe)) return 0
        return context.resources.getIdentifier(safe, "raw", context.packageName)
    }

    @ReactMethod
    fun playSfx(name: String) {
        main.post {
            if (invalidated) return@post
            val existing = sfxIds[name]
            if (existing != null) {
                runCatching { soundPool.value.play(existing, 0.7f, 0.7f, 1, 0, 1f) }
                return@post
            }
            val resId = rawResId(name)
            if (resId == 0) return@post
            val loaded = runCatching { soundPool.value.load(context, resId, 1) }.getOrDefault(0)
            if (loaded != 0) sfxIds[name] = loaded
        }
    }

    @ReactMethod
    fun setMusic(enabled: Boolean, trackName: String, volume: Double) {
        main.post {
            if (invalidated) return@post
            musicEnabled = enabled
            currentVolume = (if (volume.isFinite()) volume else 0.35).toFloat().coerceIn(0f, 1f)
            if (!enabled) {
                stopMusicInternal()
                return@post
            }
            if (trackName != currentTrack || musicPlayer == null) {
                stopMusicInternal()
                val resId = rawResId(trackName)
                if (resId == 0) return@post
                val mp = MediaPlayer.create(context, resId) ?: return@post
                mp.isLooping = true
                musicPlayer = mp
                currentTrack = trackName
            }
            applyVolume()
            if (!ducked && musicPlayer?.isPlaying != true) {
                runCatching { musicPlayer?.start() }
            }
        }
    }

    @ReactMethod
    fun setPaused(paused: Boolean) {
        main.post {
            if (invalidated) return@post
            ducked = paused
            val mp = musicPlayer ?: return@post
            if (paused || !musicEnabled) {
                if (mp.isPlaying) runCatching { mp.pause() }
            } else {
                applyVolume()
                if (!mp.isPlaying) runCatching { mp.start() }
            }
        }
    }

    private fun applyVolume() {
        val v = if (ducked) 0f else currentVolume
        runCatching { musicPlayer?.setVolume(v, v) }
    }

    private fun stopMusicInternal() {
        musicPlayer?.let { mp ->
            runCatching {
                if (mp.isPlaying) mp.stop()
                mp.release()
            }
        }
        musicPlayer = null
        currentTrack = null
    }

    override fun invalidate() {
        invalidated = true
        main.post {
            stopMusicInternal()
            if (soundPool.isInitialized()) runCatching { soundPool.value.release() }
            sfxIds.clear()
        }
        super.invalidate()
    }

    private companion object {
        val SAFE_RES_NAME = Regex("^[a-z0-9_]{1,40}$")
    }
}
