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
    private var recordThread: Thread? = null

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
    private var usingFrontCamera = true
    private var lastFrameSentAt = 0L

    private fun emit(event: String, params: com.facebook.react.bridge.WritableMap) {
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

        recordThread = Thread({
            val samples = ShortArray(CHUNK_SAMPLES)
            val bytes = ByteArray(CHUNK_SAMPLES * 2)
            val buf = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
            try {
                recorder.startRecording()
                while (recording.get()) {
                    val count = recorder.read(samples, 0, CHUNK_SAMPLES)
                    if (count <= 0) continue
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
                runCatching {
                    if (recorder.recordingState == AudioRecord.RECORDSTATE_RECORDING) recorder.stop()
                }
                recorder.release()
            }
        }, "CuTitLiveMic").apply { start() }
        promise.resolve(true)
    }

    @ReactMethod
    fun stopMic() {
        recording.set(false)
        recordThread = null
    }

    @ReactMethod
    fun preparePlayer() {
        synchronized(trackLock) {
            if (audioTrack != null) return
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
            audioTrack = AudioTrack(
                attrs,
                format,
                minBuf * 2,
                AudioTrack.MODE_STREAM,
                android.media.AudioManager.AUDIO_SESSION_ID_GENERATE,
            ).apply { play() }
        }
    }

    @ReactMethod
    fun enqueuePcm(base64Data: String) {
        val pcm = runCatching { Base64.decode(base64Data, Base64.DEFAULT) }.getOrNull() ?: return
        if (pcm.isEmpty()) return
        synchronized(trackLock) {
            if (audioTrack == null) preparePlayer()
            val track = audioTrack ?: return
            if (track.playState != AudioTrack.PLAYSTATE_PLAYING) track.play()
            track.write(pcm, 0, pcm.size, AudioTrack.WRITE_NON_BLOCKING)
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
        usingFrontCamera = front
        stopCamera()
        ensureCameraThread()
        val handler = cameraHandler ?: run {
            promise.reject("E_CAMERA_FAILED", "No camera handler")
            return
        }
        try {
            val manager = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
            val targetFacing = if (front) CameraCharacteristics.LENS_FACING_FRONT else CameraCharacteristics.LENS_FACING_BACK
            val cameraId = manager.cameraIdList.firstOrNull { id ->
                manager.getCameraCharacteristics(id).get(CameraCharacteristics.LENS_FACING) == targetFacing
            } ?: manager.cameraIdList.firstOrNull()
            if (cameraId == null) {
                promise.reject("E_CAMERA_NONE", "No camera available")
                return
            }

            val reader = ImageReader.newInstance(640, 480, ImageFormat.JPEG, 2)
            imageReader = reader
            reader.setOnImageAvailableListener({ r ->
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

            manager.openCamera(cameraId, object : CameraDevice.StateCallback() {
                override fun onOpened(device: CameraDevice) {
                    cameraDevice = device
                    startCaptureSession(device, reader.surface, handler)
                    promise.resolve(true)
                }

                override fun onDisconnected(device: CameraDevice) {
                    device.close()
                    if (cameraDevice === device) cameraDevice = null
                }

                override fun onError(device: CameraDevice, error: Int) {
                    device.close()
                    if (cameraDevice === device) cameraDevice = null
                    promise.reject("E_CAMERA_ERROR", "Camera error $error")
                }
            }, handler)
        } catch (err: Exception) {
            stopCamera()
            promise.reject("E_CAMERA_FAILED", err)
        }
    }

    private fun startCaptureSession(device: CameraDevice, readerSurface: Surface, handler: Handler) {
        val surfaces = mutableListOf(readerSurface)
        val previewTexture: SurfaceTexture? = previewHolder?.surfaceTexture
        val previewSurface = previewTexture?.let {
            it.setDefaultBufferSize(640, 480)
            Surface(it).also { s -> surfaces.add(s) }
        }
        try {
            @Suppress("DEPRECATION")
            device.createCaptureSession(surfaces, object : CameraCaptureSession.StateCallback() {
                override fun onConfigured(session: CameraCaptureSession) {
                    captureSession = session
                    val req = device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply {
                        addTarget(readerSurface)
                        if (previewSurface != null) addTarget(previewSurface)
                        set(CaptureRequest.CONTROL_MODE, CaptureRequest.CONTROL_MODE_AUTO)
                    }.build()
                    runCatching { session.setRepeatingRequest(req, null, handler) }
                }

                override fun onConfigureFailed(session: CameraCaptureSession) = Unit
            }, handler)
        } catch (_: Exception) {
            // Camera closed during setup
        }
    }

    private fun normalizeAndEncodeJpeg(raw: ByteArray, mirror: Boolean): String? {
        val bmp = BitmapFactory.decodeByteArray(raw, 0, raw.size) ?: return null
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
        runCatching { captureSession?.close() }
        captureSession = null
        runCatching { cameraDevice?.close() }
        cameraDevice = null
        runCatching { imageReader?.close() }
        imageReader = null
        lastFrameSentAt = 0L
    }

    private fun ensureCameraThread() {
        if (cameraThread != null) return
        val thread = HandlerThread("CuTitLiveCamera").apply { start() }
        cameraThread = thread
        cameraHandler = Handler(thread.looper)
    }

    override fun invalidate() {
        stopMic()
        disposePlayer()
        stopCamera()
        cameraThread?.quitSafely()
        cameraThread = null
        cameraHandler = null
        super.invalidate()
    }

    companion object {
        private const val CHUNK_SAMPLES = 1024 // ~64ms at 16 kHz
        @Volatile
        var previewHolder: TextureView? = null
    }
}
