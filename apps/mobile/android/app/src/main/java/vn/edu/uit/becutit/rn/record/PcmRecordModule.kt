package vn.edu.uit.becutit.rn.record

import android.Manifest
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.SystemClock
import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Callback
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.sqrt

class PcmRecordModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {

    private class Session(val id: String, val speechEndpoint: Boolean) {
        @Volatile var stopRequested = false
        @Volatile var abandoned = false
    }

    private class EmptyRecording : Exception()

    private val lock = Any()
    private var active: Session? = null
    private var speechInvalidated = false
    @Volatile private var invalidated = false
    private val listenerCount = AtomicInteger(0)
    // Only exact opt-in WAVs created by this module; never generic recordings.
    private val completedSpeech = mutableSetOf<File>()

    private fun ownRecording(path: String): File {
        val file = File(path).canonicalFile
        check(file.isFile && file.parentFile == context.cacheDir.canonicalFile &&
            file.name.startsWith("cutit-record-") && file.extension == "wav")
        return file
    }

    @ReactMethod
    fun discard(path: String) {
        runCatching {
            val owned = ownRecording(path)
            if (owned.delete() || !owned.exists()) synchronized(lock) { completedSpeech.remove(owned) }
        }
    }

    @ReactMethod
    fun samples(path: String, promise: Promise) {
        try {
            val file = ownRecording(path)
            val result = RandomAccessFile(file, "r").use { input ->
                check(input.length() >= 44) { "Invalid WAV file" }
                input.seek(44)
                val bytes = ByteArray(minOf((input.length() - 44).coerceAtLeast(0), SAMPLE_RATE * 2L * 4).toInt())
                input.readFully(bytes)
                val pcm = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
                Arguments.createArray().apply {
                    while (pcm.remaining() >= Short.SIZE_BYTES) pushInt(pcm.short.toInt())
                }
            }
            promise.resolve(result)
        } catch (error: Exception) {
            promise.reject("E_RECORD_READ", error)
        }
    }

    override fun getName() = TAG

    @ReactMethod
    fun addListener(@Suppress("UNUSED_PARAMETER") eventName: String) {
        listenerCount.incrementAndGet()
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        if (count <= 0) return
        listenerCount.updateAndGet { maxOf(0, it - count) }
    }

    private fun emitLevel(rms: Double) {
        if (invalidated || listenerCount.get() <= 0 || !context.hasActiveReactInstance()) return
        val clamped = if (rms.isFinite()) rms.coerceIn(0.0, 1.0) else 0.0
        runCatching {
            context
                .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit(
                    LEVEL_EVENT,
                    Arguments.createMap().apply { putDouble("rms", clamped) },
                )
        }
    }

    @ReactMethod
    fun start(id: String, onStarted: Callback, promise: Promise) {
        begin(id, false, onStarted, promise)
    }

    /** Only sentence practice requests local endpoint detection. */
    @ReactMethod
    fun startWithSpeechEnd(id: String, onStarted: Callback, promise: Promise) {
        begin(id, true, onStarted, promise)
    }

    private fun begin(id: String, speechEndpoint: Boolean, onStarted: Callback, promise: Promise) {
        if (id.isBlank() || id.length > 128) {
            promise.reject("E_RECORD_INVALID", "Invalid recording id")
            return
        }
        val session = Session(id, speechEndpoint)
        synchronized(lock) {
            if (speechEndpoint && speechInvalidated) {
                promise.reject("E_RECORD_FAILED", "Recorder is no longer available")
                return
            }
            if (active != null) {
                promise.reject("E_RECORD_BUSY", "A recording is already active")
                return
            }
            active = session
        }
        Thread({ record(session, onStarted, promise) }, TAG).start()
    }

    @ReactMethod
    fun stop(id: String) {
        synchronized(lock) {
            active?.takeIf { it.id == id }?.stopRequested = true
        }
    }

    override fun invalidate() {
        invalidated = true
        val abandonedFiles = synchronized(lock) {
            speechInvalidated = true
            active?.let {
                if (it.speechEndpoint) it.abandoned = true
                it.stopRequested = true
            }
            completedSpeech.toList().also { completedSpeech.clear() }
        }
        // The bridge may disappear before JS can discard a just-completed clip.
        abandonedFiles.forEach { runCatching { it.delete() } }
        super.invalidate()
    }

    private fun record(session: Session, onStarted: Callback, promise: Promise) {
        var file: File? = null
        try {
            if (session.stopRequested) throw EmptyRecording()
            val output = File.createTempFile("cutit-record-", ".wav", context.cacheDir)
            file = output
            val endReason = capture(output, session, onStarted)
            if (session.abandoned) throw EmptyRecording()
            val info = PcmWaveFile.read(output)
            val result = Arguments.createMap().apply {
                putString("path", output.absolutePath)
                putInt("sampleRate", info.sampleRate)
                putInt("channels", info.channels)
                putInt("bitsPerSample", info.bitsPerSample)
                putDouble("durationMs", info.durationMs)
                putInt("bytes", info.bytes)
                putDouble("rms", info.rms)
                putDouble("peak", info.peak)
                if (session.speechEndpoint) putString("endpointReason", endReason.wire)
            }
            Log.i(
                TAG,
                "sampleRate=${info.sampleRate} channels=${info.channels} " +
                    "bitsPerSample=${info.bitsPerSample} durationMs=${info.durationMs} " +
                    "bytes=${info.bytes} rms=${info.rms} peak=${info.peak}",
            )
            if (session.speechEndpoint) {
                synchronized(lock) {
                    if (speechInvalidated || session.abandoned || active !== session) throw EmptyRecording()
                    // Track before releasing this session so invalidate cannot
                    // miss the exact path between native completion and JS discard.
                    completedSpeech.add(output.canonicalFile)
                    active = null
                }
            } else clearActive(session)
            promise.resolve(result)
        } catch (error: Exception) {
            file?.let { failed ->
                runCatching {
                    val owned = failed.canonicalFile
                    if (owned.delete() || !owned.exists()) synchronized(lock) { completedSpeech.remove(owned) }
                }
            }
            clearActive(session)
            if (error is EmptyRecording) {
                promise.reject("E_RECORD_EMPTY", "No PCM samples were captured")
            } else {
                promise.reject("E_RECORD_FAILED", error)
            }
        }
    }

    private fun clearActive(session: Session) {
        synchronized(lock) {
            if (active === session) active = null
        }
    }

    private fun capture(file: File, session: Session, onStarted: Callback): SpeechEnd {
        val channelMask = AudioFormat.CHANNEL_IN_MONO
        val encoding = AudioFormat.ENCODING_PCM_16BIT
        val minBufferBytes = AudioRecord.getMinBufferSize(SAMPLE_RATE, channelMask, encoding)
        check(minBufferBytes > 0) { "Unsupported PCM format" }
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            throw SecurityException("RECORD_AUDIO permission is required")
        }
        val recorder = AudioRecord(
            MediaRecorder.AudioSource.VOICE_RECOGNITION,
            SAMPLE_RATE,
            channelMask,
            encoding,
            maxOf(minBufferBytes, CHUNK_SAMPLES * Short.SIZE_BYTES * 2),
        )
        try {
            check(recorder.state == AudioRecord.STATE_INITIALIZED) { "AudioRecord initialization failed" }
            return RandomAccessFile(file, "rw").use { output ->
                PcmWaveFile.writeHeader(output, SAMPLE_RATE, 0)
                if (session.stopRequested) throw EmptyRecording()
                recorder.startRecording()
                check(recorder.recordingState == AudioRecord.RECORDSTATE_RECORDING) {
                    "Microphone did not start"
                }
                val limitSeconds = if (session.speechEndpoint) SPEECH_MAX_SECONDS else MAX_SECONDS
                val deadline = SystemClock.elapsedRealtime() + limitSeconds * 1000L
                val endpoint = if (session.speechEndpoint) SpeechEndpoint() else null
                onStarted.invoke()

                val samples = ShortArray(CHUNK_SAMPLES)
                val pcm = ByteBuffer.allocate(CHUNK_SAMPLES * Short.SIZE_BYTES)
                    .order(ByteOrder.LITTLE_ENDIAN)
                var totalSamples = 0
                val maxSamples = limitSeconds * SAMPLE_RATE
                var endpointReason: SpeechEnd? = null
                var levelSquares = 0.0
                var levelCount = 0
                var lastLevelAt = SystemClock.elapsedRealtime() - LEVEL_INTERVAL_MS
                while (!session.stopRequested && totalSamples < maxSamples &&
                    SystemClock.elapsedRealtime() < deadline
                ) {
                    val requested = minOf(samples.size, maxSamples - totalSamples)
                    val count = recorder.read(samples, 0, requested, AudioRecord.READ_NON_BLOCKING)
                    check(count >= 0) { "AudioRecord.read failed: $count" }
                    if (count == 0) {
                        Thread.sleep(5)
                        continue
                    }
                    pcm.clear()
                    for (index in 0 until count) pcm.putShort(samples[index])
                    output.write(pcm.array(), 0, count * Short.SIZE_BYTES)
                    totalSamples += count
                    // Local PCM only; no audio chunks leave the device.
                    endpointReason = endpoint?.feed(samples, count)
                    if (endpointReason != null) break
                    if (listenerCount.get() > 0) {
                        for (index in 0 until count) {
                            val norm = samples[index] / 32_768.0
                            levelSquares += norm * norm
                        }
                        levelCount += count
                        val now = SystemClock.elapsedRealtime()
                        if (now - lastLevelAt >= LEVEL_INTERVAL_MS && levelCount > 0) {
                            emitLevel(sqrt(levelSquares / levelCount))
                            levelSquares = 0.0
                            levelCount = 0
                            lastLevelAt = now
                        }
                    } else {
                        levelSquares = 0.0
                        levelCount = 0
                    }
                }
                if (totalSamples == 0) throw EmptyRecording()
                PcmWaveFile.writeHeader(output, SAMPLE_RATE, totalSamples * Short.SIZE_BYTES)
                endpointReason ?: if (session.stopRequested) SpeechEnd.MANUAL
                    else endpoint?.atLimit() ?: SpeechEnd.LIMIT
            }
        } finally {
            try {
                if (recorder.recordingState == AudioRecord.RECORDSTATE_RECORDING) recorder.stop()
            } finally {
                recorder.release()
            }
        }
    }

    private companion object {
        const val TAG = "CuTitRecord"
        const val SAMPLE_RATE = 16_000
        const val MAX_SECONDS = 60
        const val SPEECH_MAX_SECONDS = 8
        const val CHUNK_SAMPLES = 320
        const val LEVEL_EVENT = "pcmRecordLevel"
        const val LEVEL_INTERVAL_MS = 60L
    }
}
