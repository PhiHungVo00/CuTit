package vn.edu.uit.becutit.rn.media

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.media.MediaMetadataRetriever
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.OpenableColumns
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.io.FileOutputStream
import java.util.UUID

class MediaPickerModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context), ActivityEventListener {

    private val main = Handler(Looper.getMainLooper())
    private var pendingPromise: Promise? = null
    private var pendingMode: String? = null
    private var pendingMaxEdge: Int = 1280

    private val recorderLock = Any()
    private var invalidated = false
    private var recorder: MediaRecorder? = null
    private var recordingStopped = false
    private var voiceFile: File? = null
    private var voiceStartMs: Long = 0L
    private val amplitudes = mutableListOf<Int>()
    private var ampRunnable: Runnable? = null

    init {
        context.addActivityEventListener(this)
    }

    override fun getName() = "CuTitMediaPicker"

    override fun onNewIntent(intent: Intent) = Unit

    @ReactMethod
    fun pickImage(maxEdge: Int, promise: Promise) {
        val activity = reactApplicationContext.currentActivity
        if (activity == null) {
            promise.reject("E_NO_ACTIVITY", "No active activity")
            return
        }
        if (pendingPromise != null) {
            promise.reject("E_BUSY", "Picker already active")
            return
        }
        pendingPromise = promise
        pendingMode = "image"
        pendingMaxEdge = maxEdge.coerceIn(320, 1280)
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "image/*"
            putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/jpeg", "image/png", "image/webp"))
        }
        try {
            activity.startActivityForResult(intent, REQ_PICK_IMAGE)
        } catch (err: Exception) {
            clearPending()?.reject("E_PICK_FAILED", err)
        }
    }

    @ReactMethod
    fun pickVoiceFile(promise: Promise) {
        val activity = reactApplicationContext.currentActivity
        if (activity == null) {
            promise.reject("E_NO_ACTIVITY", "No active activity")
            return
        }
        if (pendingPromise != null) {
            promise.reject("E_BUSY", "Picker already active")
            return
        }
        pendingPromise = promise
        pendingMode = "voice"
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "audio/*"
            putExtra(
                Intent.EXTRA_MIME_TYPES,
                arrayOf("audio/ogg", "audio/mp4", "audio/x-m4a", "audio/m4a", "audio/webm"),
            )
        }
        try {
            activity.startActivityForResult(intent, REQ_PICK_VOICE)
        } catch (err: Exception) {
            clearPending()?.reject("E_PICK_FAILED", err)
        }
    }

    @ReactMethod
    fun startVoiceRecording(promise: Promise) = synchronized(recorderLock) {
        if (invalidated || voiceFile != null) {
            promise.reject("E_RECORD_BUSY", "Already recording")
            return
        }
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            promise.reject("E_RECORD_PERMISSION", "RECORD_AUDIO permission required")
            return
        }
        try {
            val file = File(context.cacheDir, "cutit-voice-${UUID.randomUUID()}.m4a")
            val r = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                MediaRecorder(context)
            } else {
                @Suppress("DEPRECATION")
                MediaRecorder()
            }
            recorder = r
            voiceFile = file
            recordingStopped = false
            r.setAudioSource(MediaRecorder.AudioSource.MIC)
            r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            r.setAudioSamplingRate(16_000)
            r.setAudioEncodingBitRate(32_000)
            r.setAudioChannels(1)
            r.setMaxDuration(120_000)
            r.setOnInfoListener { source, what, _ ->
                if (what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_DURATION_REACHED) {
                    synchronized(recorderLock) {
                        if (recorder === source) {
                            // Android có thể đã tự dừng. Giữ tệp đã kết thúc để gửi khi người dùng bấm dừng.
                            stopRecorderQuietly()
                            recordingStopped = true
                        }
                    }
                }
            }
            r.setOnErrorListener { source, _, _ ->
                synchronized(recorderLock) {
                    if (recorder === source) {
                        stopRecorderQuietly()
                        discardVoiceFile()
                    }
                }
            }
            r.setOutputFile(file.absolutePath)
            r.prepare()
            r.start()

            voiceStartMs = SystemClock.elapsedRealtime()
            amplitudes.clear()
            startAmplitudeSampling()
            promise.resolve(true)
        } catch (err: Exception) {
            stopRecorderQuietly()
            voiceFile?.delete()
            voiceFile = null
            promise.reject("E_RECORD_FAILED", err)
        }
    }

    @ReactMethod
    fun stopVoiceRecording(cancel: Boolean, promise: Promise) = synchronized(recorderLock) {
        val file = voiceFile
        if (file == null) {
            if (cancel) promise.resolve(null)
            else promise.reject("E_NOT_RECORDING", "Not recording")
            return
        }
        val stopped = recordingStopped || stopRecorderQuietly()
        recordingStopped = false
        voiceFile = null
        val durationMs = (SystemClock.elapsedRealtime() - voiceStartMs).coerceAtLeast(0L)
        val rawAmps = amplitudes.toList()
        amplitudes.clear()

        if (cancel || !stopped || durationMs < 400 || !file.exists() || file.length() == 0L) {
            file.delete()
            if (cancel) promise.resolve(null)
            else promise.reject("E_RECORD_SHORT", "Recording too short")
            return
        }

        val wave = resampleWaveform(rawAmps, 48)
        val map = Arguments.createMap().apply {
            putString("uri", "file://${file.absolutePath}")
            putString("name", file.name)
            putString("type", "audio/mp4")
            putDouble("durationMs", durationMs.coerceAtMost(120_000L).toDouble())
            putInt("size", file.length().toInt())
            putArray("waveform", Arguments.createArray().apply { wave.forEach { pushInt(it) } })
        }
        promise.resolve(map)
    }

    @ReactMethod
    fun cleanup(uri: String) {
        runCatching {
            val path = uri.removePrefix("file://")
            val file = File(path).canonicalFile
            if (file.parentFile == context.cacheDir.canonicalFile && file.name.startsWith("cutit-")) {
                file.delete()
            }
        }
    }

    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != REQ_PICK_IMAGE && requestCode != REQ_PICK_VOICE) return
        val promise = clearPending() ?: return
        val uri = data?.data
        if (resultCode != Activity.RESULT_OK || uri == null) {
            promise.resolve(null)
            return
        }
        Thread {
            try {
                if (requestCode == REQ_PICK_IMAGE) {
                    val result = processImage(uri, pendingMaxEdge)
                    promise.resolve(result)
                } else {
                    val result = processVoice(uri)
                    promise.resolve(result)
                }
            } catch (err: Exception) {
                promise.reject("E_PROCESS_FAILED", err)
            }
        }.start()
    }

    private fun processImage(uri: Uri, maxEdge: Int) = Arguments.createMap().apply {
        val resolver = context.contentResolver
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        check(bounds.outWidth > 0 && bounds.outHeight > 0) { "Invalid image" }

        var sampleSize = 1
        val longest = maxOf(bounds.outWidth, bounds.outHeight)
        while (longest / (sampleSize * 2) >= maxEdge) sampleSize *= 2

        val decoded = resolver.openInputStream(uri)?.use {
            BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sampleSize })
        } ?: error("Cannot decode image")

        val rotation = runCatching {
            resolver.openInputStream(uri)?.use { input ->
                when (ExifInterface(input).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
                    ExifInterface.ORIENTATION_ROTATE_90 -> 90f
                    ExifInterface.ORIENTATION_ROTATE_180 -> 180f
                    ExifInterface.ORIENTATION_ROTATE_270 -> 270f
                    else -> 0f
                }
            } ?: 0f
        }.getOrDefault(0f)

        val oriented = if (rotation != 0f) {
            val matrix = Matrix().apply { postRotate(rotation) }
            Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true)
                .also { if (it !== decoded) decoded.recycle() }
        } else {
            decoded
        }

        val scale = minOf(1f, maxEdge.toFloat() / maxOf(oriented.width, oriented.height).toFloat())
        val finalBitmap = if (scale < 1f) {
            val w = maxOf(1, (oriented.width * scale).toInt())
            val h = maxOf(1, (oriented.height * scale).toInt())
            Bitmap.createScaledBitmap(oriented, w, h, true)
                .also { if (it !== oriented) oriented.recycle() }
        } else {
            oriented
        }

        val outFile = File(context.cacheDir, "cutit-upload-${UUID.randomUUID()}.jpg")
        try {
            var quality = 85
            do {
                FileOutputStream(outFile).use { fos ->
                    finalBitmap.compress(Bitmap.CompressFormat.JPEG, quality, fos)
                }
                quality -= 10
            } while (outFile.length() > MAX_IMAGE_BYTES && quality >= 45)

            check(outFile.length() <= MAX_IMAGE_BYTES) { "Image exceeds 2 MB limit" }
            putString("uri", "file://${outFile.absolutePath}")
            putString("name", "photo.jpg")
            putString("type", "image/jpeg")
            putInt("width", finalBitmap.width)
            putInt("height", finalBitmap.height)
            putInt("size", outFile.length().toInt())
        } catch (err: Exception) {
            outFile.delete()
            throw err
        } finally {
            finalBitmap.recycle()
        }
    }

    private fun processVoice(uri: Uri) = Arguments.createMap().apply {
        val resolver = context.contentResolver
        val rawMime = resolver.getType(uri) ?: "audio/mp4"
        val normalizedMime = when (rawMime.lowercase()) {
            "audio/x-m4a", "audio/m4a" -> "audio/mp4"
            else -> rawMime.lowercase()
        }
        check(normalizedMime in setOf("audio/ogg", "audio/mp4", "audio/webm")) {
            "Unsupported audio type: $normalizedMime"
        }
        val ext = when (normalizedMime) {
            "audio/ogg" -> "ogg"
            "audio/webm" -> "webm"
            else -> "m4a"
        }
        val displayName = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) c.getString(0) else null
        } ?: "voice.$ext"

        val outFile = File(context.cacheDir, "cutit-voice-${UUID.randomUUID()}.$ext")
        try {
            resolver.openInputStream(uri)?.use { input ->
                FileOutputStream(outFile).use { output ->
                    val buf = ByteArray(8192)
                    var total = 0L
                    while (true) {
                        val n = input.read(buf)
                        if (n <= 0) break
                        total += n
                        check(total <= MAX_VOICE_BYTES) { "Audio exceeds 3 MB limit" }
                        output.write(buf, 0, n)
                    }
                }
            } ?: error("Cannot read audio file")

            val durationMs = runCatching {
                val retriever = MediaMetadataRetriever()
                try {
                    retriever.setDataSource(outFile.absolutePath)
                    retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
                } finally {
                    retriever.release()
                }
            }.getOrDefault(0L)

            check(durationMs <= 120_000L) { "Audio exceeds 120s limit" }
            putString("uri", "file://${outFile.absolutePath}")
            putString("name", displayName)
            putString("type", normalizedMime)
            putDouble("durationMs", durationMs.toDouble())
            putInt("size", outFile.length().toInt())
        } catch (err: Exception) {
            outFile.delete()
            throw err
        }
    }

    private fun startAmplitudeSampling() {
        val task = object : Runnable {
            override fun run() = synchronized(recorderLock) {
                val r = recorder ?: return
                runCatching { amplitudes.add(r.maxAmplitude) }
                main.postDelayed(this, 120)
                Unit
            }
        }
        ampRunnable = task
        main.postDelayed(task, 120)
    }

    private fun stopAmplitudeSampling() {
        ampRunnable?.let { main.removeCallbacks(it) }
        ampRunnable = null
    }

    private fun stopRecorderQuietly(): Boolean {
        stopAmplitudeSampling()
        val current = recorder ?: return false
        recorder = null
        val stopped = runCatching { current.stop() }.isSuccess
        runCatching { current.release() }
        return stopped
    }

    private fun discardVoiceFile() {
        voiceFile?.delete()
        voiceFile = null
        amplitudes.clear()
    }

    private fun resampleWaveform(amps: List<Int>, target: Int): IntArray {
        if (amps.isEmpty()) return IntArray(0)
        val count = minOf(target, amps.size)
        val peak = (amps.maxOrNull() ?: 1).coerceAtLeast(1)
        return IntArray(count) { i ->
            val start = (i * amps.size) / count
            val end = maxOf(start + 1, ((i + 1) * amps.size) / count)
            val sliceMax = amps.subList(start, minOf(end, amps.size)).maxOrNull() ?: 0
            ((sliceMax.toDouble() / peak) * 255.0).toInt().coerceIn(0, 255)
        }
    }

    private fun clearPending(): Promise? {
        val p = pendingPromise
        pendingPromise = null
        pendingMode = null
        return p
    }

    override fun invalidate() {
        context.removeActivityEventListener(this)
        synchronized(recorderLock) {
            invalidated = true
            stopRecorderQuietly()
            discardVoiceFile()
        }
        clearPending()?.reject("E_CANCELLED", "Module invalidated")
        super.invalidate()
    }

    private companion object {
        const val REQ_PICK_IMAGE = 4101
        const val REQ_PICK_VOICE = 4102
        const val MAX_IMAGE_BYTES = 2 * 1024 * 1024
        const val MAX_VOICE_BYTES = 3 * 1024 * 1024
    }
}
