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
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder

class PcmRecordModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {

    private class Session(val id: String) {
        @Volatile var stopRequested = false
    }

    private class EmptyRecording : Exception()

    private val lock = Any()
    private var active: Session? = null

    private fun ownRecording(path: String): File {
        val file = File(path).canonicalFile
        check(file.isFile && file.parentFile == context.cacheDir.canonicalFile &&
            file.name.startsWith("cutit-record-") && file.extension == "wav")
        return file
    }

    @ReactMethod
    fun discard(path: String) {
        runCatching { ownRecording(path).delete() }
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
    fun start(id: String, onStarted: Callback, promise: Promise) {
        if (id.isBlank() || id.length > 128) {
            promise.reject("E_RECORD_INVALID", "Invalid recording id")
            return
        }
        val session = Session(id)
        synchronized(lock) {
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
        synchronized(lock) {
            active?.stopRequested = true
        }
        super.invalidate()
    }

    private fun record(session: Session, onStarted: Callback, promise: Promise) {
        var file: File? = null
        try {
            if (session.stopRequested) throw EmptyRecording()
            val output = File.createTempFile("cutit-record-", ".wav", context.cacheDir)
            file = output
            capture(output, session, onStarted)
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
            }
            Log.i(
                TAG,
                "sampleRate=${info.sampleRate} channels=${info.channels} " +
                    "bitsPerSample=${info.bitsPerSample} durationMs=${info.durationMs} " +
                    "bytes=${info.bytes} rms=${info.rms} peak=${info.peak}",
            )
            clearActive(session)
            promise.resolve(result)
        } catch (error: Exception) {
            file?.delete()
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

    private fun capture(file: File, session: Session, onStarted: Callback) {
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
            RandomAccessFile(file, "rw").use { output ->
                PcmWaveFile.writeHeader(output, SAMPLE_RATE, 0)
                if (session.stopRequested) throw EmptyRecording()
                recorder.startRecording()
                check(recorder.recordingState == AudioRecord.RECORDSTATE_RECORDING) {
                    "Microphone did not start"
                }
                val deadline = SystemClock.elapsedRealtime() + MAX_SECONDS * 1000L
                onStarted.invoke()

                val samples = ShortArray(CHUNK_SAMPLES)
                val pcm = ByteBuffer.allocate(CHUNK_SAMPLES * Short.SIZE_BYTES)
                    .order(ByteOrder.LITTLE_ENDIAN)
                var totalSamples = 0
                val maxSamples = MAX_SECONDS * SAMPLE_RATE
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
                }
                if (totalSamples == 0) throw EmptyRecording()
                PcmWaveFile.writeHeader(output, SAMPLE_RATE, totalSamples * Short.SIZE_BYTES)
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
        const val CHUNK_SAMPLES = 320
    }
}
