package vn.edu.uit.becutit.rn.live

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageFormat
import android.graphics.Matrix
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.ImageReader
import android.media.MediaRecorder
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.util.Base64
import android.view.Surface
import android.view.TextureView
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.sqrt

class LiveMediaModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {

    override fun getName() = "CuTitLiveMedia"

    // --- Audio Input (16 kHz PCM16 mono) ---
    private val recording = AtomicBoolean(false)
    private var micActive: AtomicBoolean? = null
    private var recordThread: Thread? = null
    private var micRecorder: AudioRecord? = null
    private val micLock = Any()
    @Volatile private var invalidated = false

    // --- Audio Output (24 kHz PCM16 mono) ---
    private var audioTrack: AudioTrack? = null
    private val trackLock = Any()
    private val trackSampleRate = 24_000
    private var lastPlayingState = false

    // --- Camera2 (preview + 1 fps JPEG frames) ---
    private var cameraThread: HandlerThread? = null
    private var cameraHandler: Handler? = null
    private var cameraDevice: CameraDevice? = null
    private var captureSession: CameraCaptureSession? = null
    private var imageReader: ImageReader? = null
    private val cameraLock = Any()
    private var previewSurface: Surface? = null
    private var cameraGeneration = 0
    private var camerasOpening = 0
    private var cameraPromise: Promise? = null
    private var lastFrameSentAt = 0L

    private fun emit(event: String, params: com.facebook.react.bridge.WritableMap) {
        if (invalidated || !context.hasActiveReactInstance()) return
        context
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(event, params)
    }

    @ReactMethod
    fun addListener(@Suppress("UNUSED_PARAMETER") eventName: String) = Unit

    @ReactMethod
    fun removeListeners(@Suppress("UNUSED_PARAMETER") count: Int) = Unit

    @ReactMethod
    fun startMic(promise: Promise) {
        val stoppingThread = synchronized(micLock) {
            if (invalidated) {
                promise.reject("E_MIC_BUSY", "Microphone is closing")
                return
            }
            if (recordThread?.isAlive == true && micActive?.get() != true) recordThread else null
        }
        if (stoppingThread != null) {
            runCatching { stoppingThread.join(STOP_JOIN_TIMEOUT_MS) }
        }
        synchronized(micLock) {
            if (invalidated) {
                promise.reject("E_MIC_BUSY", "Microphone is closing")
                return
            }
            if (recordThread?.isAlive == true && micActive?.get() != true) {
                promise.reject("E_MIC_BUSY", "Microphone is stopping")
                return
            }
            if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                promise.reject("E_MIC_PERMISSION", "RECORD_AUDIO permission required")
                return
            }
            if (recording.getAndSet(true)) {
                promise.resolve(true)
                return
            }
            val rate = 16_000
            val minBuf = AudioRecord.getMinBufferSize(
                rate,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
            )
            if (minBuf <= 0) {
                recording.set(false)
                promise.reject("E_MIC_UNSUPPORTED", "PCM 16kHz unsupported")
                return
            }
            val recorder = try {
                AudioRecord(
                    MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                    rate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    maxOf(minBuf, CHUNK_SAMPLES * 4),
                )
            } catch (err: Exception) {
                recording.set(false)
                promise.reject("E_MIC_FAILED", err)
                return
            }
            if (recorder.state != AudioRecord.STATE_INITIALIZED) {
                recorder.release()
                recording.set(false)
                promise.reject("E_MIC_FAILED", "AudioRecord init failed")
                return
            }

            try {
                recorder.startRecording()
                check(recorder.recordingState == AudioRecord.RECORDSTATE_RECORDING)
            } catch (err: Exception) {
                recorder.release()
                recording.set(false)
                promise.reject("E_MIC_FAILED", err)
                return
            }
            val sessionActive = AtomicBoolean(true)
            micActive = sessionActive
            micRecorder = recorder
            val thread = Thread({
                val samples = ShortArray(CHUNK_SAMPLES)
                val bytes = ByteArray(CHUNK_SAMPLES * 2)
                val buf = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
                try {
                    while (sessionActive.get()) {
                        val count = recorder.read(samples, 0, CHUNK_SAMPLES)
                        if (count < 0 || !sessionActive.get()) break
                        if (count == 0) continue
                        var sumSq = 0.0
                        buf.clear()
                        for (i in 0 until count) {
                            val s = samples[i]
                            buf.putShort(s)
                            val norm = s / 32768.0
                            sumSq += norm * norm
                        }
                        val rms = sqrt(sumSq / count)
                        val encoded = Base64.encodeToString(bytes, 0, count * 2, Base64.NO_WRAP)
                        emit(
                            "liveAudioChunk",
                            Arguments.createMap().apply {
                                putString("data", encoded)
                                putDouble("rms", rms)
                            },
                        )
                    }
                } catch (_: Exception) {
                    // Stop gracefully when ending call
                } finally {
                    sessionActive.set(false)
                    val self = Thread.currentThread()
                    val stopInFinally: Boolean
                    synchronized(micLock) {
                        stopInFinally = micRecorder === recorder
                        if (stopInFinally) micRecorder = null
                        if (micActive === sessionActive) micActive = null
                        if (recordThread === self) {
                            recordThread = null
                            recording.set(false)
                        }
                    }
                    if (stopInFinally) {
                        runCatching {
                            if (recorder.recordingState == AudioRecord.RECORDSTATE_RECORDING) recorder.stop()
                        }
                    }
                    runCatching { recorder.release() }
                }
            }, "CuTitLiveMic")
            recordThread = thread
            thread.start()
            promise.resolve(true)
        }
    }

    @ReactMethod
    fun stopMic() {
        val thread: Thread?
        synchronized(micLock) {
            recording.set(false)
            micActive?.set(false)
            micActive = null
            runCatching { micRecorder?.stop() }
            micRecorder = null
            thread = recordThread
            if (thread?.isAlive != true) recordThread = null
        }
        // Chờ ngoài micLock để finally của luồng ghi có thể dọn micRecorder/recordThread mà không tự kẹt.
        runCatching { thread?.join(STOP_JOIN_TIMEOUT_MS) }
        synchronized(micLock) {
            if (thread != null && recordThread === thread && !thread.isAlive) {
                recordThread = null
            }
        }
    }

    @ReactMethod
    fun preparePlayer() {
        synchronized(trackLock) {
            if (invalidated || audioTrack != null) return
            val minBuf = AudioTrack.getMinBufferSize(
                trackSampleRate,
                AudioFormat.CHANNEL_OUT_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
            ).coerceAtLeast(4800)
            val attrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build()
            val format = AudioFormat.Builder()
                .setSampleRate(trackSampleRate)
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .build()
            val track = runCatching {
                AudioTrack(
                    attrs,
                    format,
                    minBuf * 2,
                    AudioTrack.MODE_STREAM,
                    android.media.AudioManager.AUDIO_SESSION_ID_GENERATE,
                )
            }.getOrNull() ?: return
            if (track.state != AudioTrack.STATE_INITIALIZED || runCatching { track.play() }.isFailure) {
                track.release()
                return
            }
            audioTrack = track
        }
    }

    @ReactMethod
    fun enqueuePcm(base64Data: String) {
        if (invalidated || base64Data.isEmpty() || base64Data.length > MAX_PCM_BASE64_LEN) return
        val pcm = runCatching { Base64.decode(base64Data, Base64.DEFAULT) }.getOrNull() ?: return
        if (pcm.isEmpty()) return
        synchronized(trackLock) {
            if (invalidated) return
            if (audioTrack == null) preparePlayer()
            val track = audioTrack ?: return
            val count = runCatching {
                if (track.playState != AudioTrack.PLAYSTATE_PLAYING) track.play()
                track.write(pcm, 0, pcm.size, AudioTrack.WRITE_NON_BLOCKING)
            }.getOrDefault(0)
            if (count <= 0) return
            if (!lastPlayingState) {
                lastPlayingState = true
                emit("livePlaybackState", Arguments.createMap().apply { putBoolean("playing", true) })
            }
        }
    }

    @ReactMethod
    fun stopPlayback() {
        synchronized(trackLock) {
            audioTrack?.let { track ->
                runCatching {
                    track.pause()
                    track.flush()
                }
            }
            if (lastPlayingState) {
                lastPlayingState = false
                emit("livePlaybackState", Arguments.createMap().apply { putBoolean("playing", false) })
            }
        }
    }

    @ReactMethod
    fun disposePlayer() {
        stopPlayback()
        synchronized(trackLock) {
            runCatching { audioTrack?.release() }
            audioTrack = null
        }
    }

    @SuppressLint("MissingPermission")
    @ReactMethod
    fun startCamera(front: Boolean, promise: Promise) {
        if (context.checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            promise.reject("E_CAMERA_PERMISSION", "CAMERA permission required")
            return
        }
        synchronized(cameraLock) {
            if (invalidated) {
                promise.reject("E_CAMERA_CANCELLED", "Camera module closed")
                return
            }
            ensureCameraThread()
            val handler = checkNotNull(cameraHandler)
            handler.post { openCamera(front, promise, handler) }
        }
    }

    @SuppressLint("MissingPermission")
    private fun openCamera(front: Boolean, promise: Promise, handler: Handler) {
        closeCamera()
        if (invalidated) {
            promise.reject("E_CAMERA_CANCELLED", "Camera module closed")
            return
        }
        cameraPromise = promise
        val generation = cameraGeneration
        try {
            val manager = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
            val targetFacing = if (front) CameraCharacteristics.LENS_FACING_FRONT else CameraCharacteristics.LENS_FACING_BACK
            val cameraId = manager.cameraIdList.firstOrNull { id ->
                manager.getCameraCharacteristics(id).get(CameraCharacteristics.LENS_FACING) == targetFacing
            } ?: manager.cameraIdList.firstOrNull()
            if (cameraId == null) {
                failCamera("No camera available")
                return
            }

            val reader = ImageReader.newInstance(640, 480, ImageFormat.JPEG, 2)
            imageReader = reader
            reader.setOnImageAvailableListener({ r ->
                if (invalidated || generation != cameraGeneration) return@setOnImageAvailableListener
                val img = r.acquireLatestImage() ?: return@setOnImageAvailableListener
                try {
                    val now = SystemClock.elapsedRealtime()
                    if (now - lastFrameSentAt < 950) return@setOnImageAvailableListener
                    lastFrameSentAt = now
                    val buffer = img.planes[0].buffer
                    val jpegBytes = ByteArray(buffer.remaining())
                    buffer.get(jpegBytes)
                    val encoded = normalizeAndEncodeJpeg(jpegBytes, front)
                    if (encoded != null) {
                        emit("liveVideoFrame", Arguments.createMap().apply { putString("data", encoded) })
                    }
                } finally {
                    img.close()
                }
            }, handler)

            camerasOpening += 1
            try {
                manager.openCamera(cameraId, cameraCallback(reader, handler, generation), handler)
            } catch (err: Exception) {
                camerasOpening -= 1
                throw err
            }
        } catch (_: Exception) {
            failCamera("Cannot open camera")
        }
    }

    private fun cameraCallback(reader: ImageReader, handler: Handler, generation: Int) =
        object : CameraDevice.StateCallback() {
            private var opening = true

            private fun openedOrFailed() {
                if (!opening) return
                opening = false
                camerasOpening -= 1
                quitCameraThreadIfIdle(handler)
            }

            override fun onOpened(device: CameraDevice) {
                if (invalidated || generation != cameraGeneration) {
                    device.close()
                    openedOrFailed()
                    return
                }
                openedOrFailed()
                cameraDevice = device
                startCaptureSession(device, reader.surface, handler, generation)
            }

            override fun onDisconnected(device: CameraDevice) {
                device.close()
                openedOrFailed()
                if (generation == cameraGeneration) failCamera("Camera disconnected")
            }

            override fun onError(device: CameraDevice, error: Int) {
                device.close()
                openedOrFailed()
                if (generation == cameraGeneration) failCamera("Camera error $error")
            }
        }

    private fun quitCameraThreadIfIdle(handler: Handler) {
        if (invalidated && camerasOpening == 0) handler.looper.quitSafely()
    }

    private fun startCaptureSession(
        device: CameraDevice,
        readerSurface: Surface,
        handler: Handler,
        generation: Int,
        previewRetries: Int = 10,
    ) {
        if (invalidated || generation != cameraGeneration) return
        val texture: SurfaceTexture? = previewHolder?.surfaceTexture
        if (texture == null && previewRetries > 0) {
            handler.postDelayed({
                startCaptureSession(device, readerSurface, handler, generation, previewRetries - 1)
            }, 30)
            return
        }
        try {
            val preview = texture?.let {
                it.setDefaultBufferSize(640, 480)
                Surface(it)
            }
            previewSurface = preview
            val surfaces = listOfNotNull(readerSurface, preview)
            @Suppress("DEPRECATION")
            device.createCaptureSession(surfaces, object : CameraCaptureSession.StateCallback() {
                override fun onConfigured(session: CameraCaptureSession) {
                    if (invalidated || generation != cameraGeneration) {
                        session.close()
                        return
                    }
                    captureSession = session
                    try {
                        val req = device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply {
                            addTarget(readerSurface)
                            if (preview != null) addTarget(preview)
                            set(CaptureRequest.CONTROL_MODE, CaptureRequest.CONTROL_MODE_AUTO)
                        }.build()
                        session.setRepeatingRequest(req, null, handler)
                        val pending = cameraPromise
                        cameraPromise = null
                        pending?.resolve(true)
                    } catch (_: Exception) {
                        failCamera("Cannot start camera capture")
                    }
                }

                override fun onConfigureFailed(session: CameraCaptureSession) {
                    session.close()
                    if (generation == cameraGeneration) failCamera("Cannot configure camera")
                }
            }, handler)
        } catch (_: Exception) {
            failCamera("Cannot create camera session")
        }
    }

    private fun failCamera(message: String) {
        val pending = cameraPromise
        cameraPromise = null
        closeCamera()
        if (pending != null) pending.reject("E_CAMERA_FAILED", message)
        else emit("liveCameraError", Arguments.createMap())
    }

    private fun normalizeAndEncodeJpeg(raw: ByteArray, mirror: Boolean): String? {
        if (raw.isEmpty() || raw.size > MAX_RAW_FRAME_BYTES) return null
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(raw, 0, raw.size, bounds)
        if (bounds.outWidth !in 1..MAX_FRAME_DIMENSION || bounds.outHeight !in 1..MAX_FRAME_DIMENSION) {
            return null
        }
        var sampleSize = 1
        val longest = maxOf(bounds.outWidth, bounds.outHeight)
        while (longest / (sampleSize * 2) >= 640) sampleSize *= 2
        val bmp = BitmapFactory.decodeByteArray(
            raw,
            0,
            raw.size,
            BitmapFactory.Options().apply { inSampleSize = sampleSize },
        ) ?: return null
        return try {
            val scale = minOf(1f, 640f / maxOf(bmp.width, bmp.height).toFloat())
            val matrix = Matrix().apply {
                if (scale < 1f) postScale(scale, scale)
                if (mirror) postScale(-1f, 1f)
            }
            val finalBmp = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, matrix, true)
            try {
                val out = ByteArrayOutputStream()
                finalBmp.compress(Bitmap.CompressFormat.JPEG, 65, out)
                Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
            } finally {
                if (finalBmp !== bmp) finalBmp.recycle()
            }
        } finally {
            bmp.recycle()
        }
    }

    @ReactMethod
    fun stopCamera() {
        synchronized(cameraLock) { cameraHandler?.post { closeCamera() } }
    }

    private fun closeCamera() {
        cameraGeneration += 1
        val pending = cameraPromise
        cameraPromise = null
        pending?.reject("E_CAMERA_CANCELLED", "Camera stopped")
        runCatching { captureSession?.close() }
        captureSession = null
        runCatching { cameraDevice?.close() }
        cameraDevice = null
        runCatching { imageReader?.close() }
        imageReader = null
        previewSurface?.release()
        previewSurface = null
        lastFrameSentAt = 0L
    }

    private fun ensureCameraThread() {
        if (cameraThread != null) return
        val thread = HandlerThread("CuTitLiveCamera").apply { start() }
        cameraThread = thread
        cameraHandler = Handler(thread.looper)
    }

    override fun invalidate() {
        invalidated = true
        stopMic()
        disposePlayer()
        synchronized(cameraLock) {
            val handler = cameraHandler
            // Đợi callback mở camera còn chờ để có thể đóng CameraDevice nó trả về.
            handler?.post {
                closeCamera()
                quitCameraThreadIfIdle(handler)
            }
            cameraThread = null
            cameraHandler = null
        }
        super.invalidate()
    }

    companion object {
        private const val CHUNK_SAMPLES = 1024 // ~64ms at 16 kHz
        private const val STOP_JOIN_TIMEOUT_MS = 500L
        private const val MAX_PCM_BASE64_LEN = 512_000
        private const val MAX_RAW_FRAME_BYTES = 4 * 1024 * 1024
        private const val MAX_FRAME_DIMENSION = 16_384
        @Volatile
        var previewHolder: TextureView? = null
    }
}
