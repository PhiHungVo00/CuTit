package vn.edu.uit.becutit.rn.media

import android.Manifest
import android.app.Activity
import android.content.ClipData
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
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import androidx.core.content.FileProvider
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.util.UUID

class MediaPickerModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context), ActivityEventListener {

    private val main = Handler(Looper.getMainLooper())
    private val pickerLock = Any()
    private var pendingPromise: Promise? = null
    private var cameraFile: File? = null
    private var cameraUri: Uri? = null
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
        synchronized(pickerLock) {
            if (invalidated || pendingPromise != null) {
                promise.reject("E_BUSY", "Picker already active")
                return
            }
            pendingPromise = promise
            pendingMaxEdge = maxEdge.coerceIn(320, 1280)
        }
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "image/*"
            putExtra(Intent.EXTRA_MIME_TYPES, ALLOWED_IMAGE_MIMES)
        }
        try {
            activity.startActivityForResult(intent, REQ_PICK_IMAGE)
        } catch (err: Exception) {
            clearPending()?.reject("E_PICK_FAILED", err)
        }
    }

    @ReactMethod
    fun pickStudyPhoto(camera: Boolean, promise: Promise) {
        val activity = context.currentActivity
        if (activity == null) {
            promise.reject("E_PICK_FAILED", "Photo picker unavailable")
            return
        }
        if (camera && context.checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            promise.reject("E_CAMERA_PERMISSION", "CAMERA permission required")
            return
        }
        synchronized(pickerLock) {
            if (invalidated || pendingPromise != null) {
                promise.reject("E_PICK_FAILED", "Photo picker unavailable")
                return
            }
            pendingPromise = promise
        }
        try {
            val intent = if (camera) {
                val folder = File(context.cacheDir, "study-camera")
                check(folder.isDirectory || folder.mkdirs())
                val file = File.createTempFile("cutit-photo-", ".jpg", folder)
                val uri = FileProvider.getUriForFile(context, "${context.packageName}.account-export", file)
                synchronized(pickerLock) {
                    cameraFile = file
                    cameraUri = uri
                }
                Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                    putExtra(MediaStore.EXTRA_OUTPUT, uri)
                    clipData = ClipData.newRawUri("photo", uri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
                }
            } else {
                Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "image/*"
                    putExtra(Intent.EXTRA_MIME_TYPES, ALLOWED_IMAGE_MIMES)
                }
            }
            activity.startActivityForResult(intent, REQ_STUDY_PHOTO)
        } catch (error: Exception) {
            releaseCameraTemp()
            clearPending()?.reject("E_PICK_FAILED", error)
        }
    }

    @ReactMethod
    fun pickVoiceFile(promise: Promise) {
        val activity = reactApplicationContext.currentActivity
        if (activity == null) {
            promise.reject("E_NO_ACTIVITY", "No active activity")
            return
        }
        synchronized(pickerLock) {
            if (invalidated || pendingPromise != null) {
                promise.reject("E_BUSY", "Picker already active")
                return
            }
            pendingPromise = promise
        }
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

    /** Video đính kèm góp ý: tối đa 50 MB và 60 giây, không nén lại (cùng giới hạn với web). */
    @ReactMethod
    fun pickVideoFile(promise: Promise) {
        val activity = context.currentActivity
        if (activity == null) {
            promise.reject("E_NO_ACTIVITY", "No active activity")
            return
        }
        synchronized(pickerLock) {
            if (invalidated || pendingPromise != null) {
                promise.reject("E_BUSY", "Picker already active")
                return
            }
            pendingPromise = promise
        }
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "video/*"
            putExtra(Intent.EXTRA_MIME_TYPES, VIDEO_EXTENSIONS.keys.toTypedArray())
        }
        try {
            activity.startActivityForResult(intent, REQ_PICK_VIDEO)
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
            val parsed = Uri.parse(uri)
            if (parsed.scheme != "file" || !parsed.host.isNullOrEmpty()) return@runCatching
            val path = parsed.path ?: return@runCatching
            val file = File(path).canonicalFile
            if (file.isFile && file.parentFile == context.cacheDir.canonicalFile && file.name.startsWith("cutit-")) {
                file.delete()
            }
        }
    }

    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode !in listOf(REQ_PICK_IMAGE, REQ_PICK_VOICE, REQ_STUDY_PHOTO, REQ_PICK_VIDEO)) return
        val capture: File?
        val grantedUri: Uri?
        val maxEdge: Int
        val promise: Promise?
        synchronized(pickerLock) {
            capture = if (requestCode == REQ_STUDY_PHOTO) cameraFile.also { cameraFile = null } else null
            grantedUri = if (requestCode == REQ_STUDY_PHOTO) cameraUri.also { cameraUri = null } else null
            maxEdge = pendingMaxEdge
            promise = pendingPromise.also { pendingPromise = null }
        }
        grantedUri?.let { revokeCameraGrant(it) }
        if (promise == null) {
            capture?.delete()
            return
        }
        val uri = capture?.let(Uri::fromFile) ?: data?.data
        if (resultCode != Activity.RESULT_OK || uri == null) {
            capture?.delete()
            promise.resolve(null)
            return
        }
        Thread {
            try {
                if (requestCode == REQ_PICK_IMAGE) {
                    val result = processImage(uri, maxEdge)
                    promise.resolve(result)
                } else if (requestCode == REQ_PICK_VIDEO) {
                    promise.resolve(processVideo(uri))
                } else {
                    val result = if (requestCode == REQ_STUDY_PHOTO) {
                        processImage(uri, 640, inline = true, fromCamera = capture != null)
                    } else {
                        processVoice(uri)
                    }
                    promise.resolve(result)
                }
            } catch (err: VideoLimitException) {
                promise.reject(err.code, err)
            } catch (err: Exception) {
                promise.reject("E_PROCESS_FAILED", err)
            } finally {
                capture?.delete()
            }
        }.start()
    }

    private fun processImage(uri: Uri, maxEdge: Int, inline: Boolean = false, fromCamera: Boolean = false) = Arguments.createMap().apply {
        val resolver = context.contentResolver
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        check(bounds.outWidth in 1..MAX_IMAGE_DIMENSION && bounds.outHeight in 1..MAX_IMAGE_DIMENSION) {
            "Invalid image dimensions"
        }
        val mime = bounds.outMimeType?.lowercase()
        check(mime in ALLOWED_IMAGE_MIMES || (fromCamera && mime == null)) { "Unsupported image type" }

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

        val limit = if (inline) 153600 else MAX_IMAGE_BYTES
        if (inline) {
            try {
                val buffer = ByteArrayOutputStream()
                var quality = 85
                do {
                    buffer.reset()
                    finalBitmap.compress(Bitmap.CompressFormat.JPEG, quality, buffer)
                    quality -= 10
                } while (buffer.size() > limit && quality >= 25)
                check(buffer.size() <= limit) { "Image exceeds size limit" }
                putString("base64", Base64.encodeToString(buffer.toByteArray(), Base64.NO_WRAP))
                putString("name", "photo.jpg")
                putString("type", "image/jpeg")
                putInt("width", finalBitmap.width)
                putInt("height", finalBitmap.height)
                putInt("size", buffer.size())
            } finally {
                finalBitmap.recycle()
            }
            return@apply
        }

        val outFile = File(context.cacheDir, "cutit-upload-${UUID.randomUUID()}.jpg")
        try {
            var quality = 85
            do {
                FileOutputStream(outFile).use { fos ->
                    finalBitmap.compress(Bitmap.CompressFormat.JPEG, quality, fos)
                }
                quality -= 10
            } while (outFile.length() > limit && quality >= 25)

            check(outFile.length() <= limit) { "Image exceeds size limit" }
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
        val rawMime = (resolver.getType(uri) ?: "audio/mp4").substringBefore(';').trim().lowercase()
        val normalizedMime = when (rawMime) {
            "audio/x-m4a", "audio/m4a" -> "audio/mp4"
            else -> rawMime
        }
        check(normalizedMime in setOf("audio/ogg", "audio/mp4", "audio/webm")) {
            "Unsupported audio type: $normalizedMime"
        }
        val ext = when (normalizedMime) {
            "audio/ogg" -> "ogg"
            "audio/webm" -> "webm"
            else -> "m4a"
        }
        val rawName = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) c.getString(0) else null
        }
        val displayName = rawName
            ?.replace(Regex("[\\u0000-\\u001f\\u007f/\\\\]+"), "_")
            ?.trim()
            ?.take(120)
            ?.ifEmpty { null } ?: "voice.$ext"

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

    private class VideoLimitException(val code: String) : Exception(code)

    private fun processVideo(uri: Uri) = Arguments.createMap().apply {
        val resolver = context.contentResolver
        val mime = resolver.getType(uri).orEmpty().substringBefore(';').trim().lowercase()
        val ext = VIDEO_EXTENSIONS[mime] ?: error("Unsupported video type")
        // Tệp quá lớn thì báo ngay, không chép 50 MB rồi mới từ chối. Nguồn không báo dung lượng thì đếm khi chép.
        val declared = resolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst() && !c.isNull(0)) c.getLong(0) else 0L
        } ?: 0L
        if (declared > MAX_VIDEO_BYTES) throw VideoLimitException("E_VIDEO_BIG")

        val outFile = File(context.cacheDir, "cutit-video-${UUID.randomUUID()}.$ext")
        try {
            resolver.openInputStream(uri)?.use { input ->
                FileOutputStream(outFile).use { output ->
                    val buf = ByteArray(64 * 1024)
                    var total = 0L
                    while (true) {
                        val n = input.read(buf)
                        if (n <= 0) break
                        total += n
                        if (total > MAX_VIDEO_BYTES) throw VideoLimitException("E_VIDEO_BIG")
                        output.write(buf, 0, n)
                    }
                }
            } ?: error("Cannot read video file")

            val retriever = MediaMetadataRetriever()
            val durationMs = try {
                retriever.setDataSource(outFile.absolutePath)
                check(retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_VIDEO) == "yes") { "No video track" }
                retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
            } finally {
                retriever.release()
            }
            check(durationMs > 0) { "Unknown video duration" }
            if (durationMs > MAX_VIDEO_MS) throw VideoLimitException("E_VIDEO_LONG")
            putString("uri", "file://${outFile.absolutePath}")
            putString("name", "video.$ext")
            putString("type", mime)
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

    private fun revokeCameraGrant(uri: Uri) {
        runCatching {
            context.revokeUriPermission(
                uri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION,
            )
        }
    }

    private fun releaseCameraTemp() {
        val file: File?
        val uri: Uri?
        synchronized(pickerLock) {
            file = cameraFile.also { cameraFile = null }
            uri = cameraUri.also { cameraUri = null }
        }
        uri?.let { revokeCameraGrant(it) }
        file?.delete()
    }

    private fun clearPending(): Promise? = synchronized(pickerLock) {
        pendingPromise.also { pendingPromise = null }
    }

    override fun invalidate() {
        context.removeActivityEventListener(this)
        synchronized(recorderLock) {
            invalidated = true
            stopRecorderQuietly()
            discardVoiceFile()
        }
        releaseCameraTemp()
        clearPending()?.reject("E_CANCELLED", "Module invalidated")
        super.invalidate()
    }

    private companion object {
        const val REQ_PICK_IMAGE = 4101
        const val REQ_PICK_VOICE = 4102
        const val REQ_STUDY_PHOTO = 4103
        const val REQ_PICK_VIDEO = 4104
        const val MAX_VIDEO_BYTES = 50L * 1024 * 1024
        const val MAX_VIDEO_MS = 60_000L
        val VIDEO_EXTENSIONS = mapOf("video/mp4" to "mp4", "video/webm" to "webm", "video/quicktime" to "mov")
        const val MAX_IMAGE_BYTES = 2 * 1024 * 1024
        const val MAX_VOICE_BYTES = 3 * 1024 * 1024
        const val MAX_IMAGE_DIMENSION = 16_384
        val ALLOWED_IMAGE_MIMES = arrayOf("image/jpeg", "image/png", "image/webp")
    }
}
