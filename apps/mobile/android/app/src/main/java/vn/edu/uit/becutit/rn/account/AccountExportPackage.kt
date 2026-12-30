package vn.edu.uit.becutit.rn.account

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.content.FileProvider
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import vn.edu.uit.becutit.rn.BuildConfig

class AccountExportPackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
        listOf(AccountExportModule(context))

    override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

private class AccountExportModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {
    private val worker = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private val root = File(context.cacheDir, "account-exports")

    override fun getName() = "CuTitAccountExport"

    private class ExportValidationException(message: String) : Exception(message)

    private fun runOnWorker(promise: Promise, block: () -> Unit) {
        if (worker.isShutdown) {
            promise.reject("E_EXPORT", "Module invalidated")
            return
        }
        try {
            worker.execute(block)
        } catch (error: RejectedExecutionException) {
            promise.reject("E_EXPORT", error)
        }
    }

    private fun parseValidBaseUri(raw: String): URI {
        val trimmed = raw.trim().trimEnd('/')
        if (trimmed.isEmpty() || trimmed.any { it <= ' ' || it.code == 127 || it == '\\' }) {
            throw ExportValidationException("Invalid gateway URL")
        }
        val uri = URI(trimmed)
        val scheme = uri.scheme?.lowercase(Locale.ROOT)
        val allowedScheme = scheme == "https" || (BuildConfig.DEBUG && scheme == "http")
        val validPort = uri.port == -1 || uri.port in 1..65535
        if (!allowedScheme || uri.host.isNullOrBlank() || !validPort ||
            uri.userInfo != null || uri.query != null || uri.fragment != null) {
            throw ExportValidationException("Invalid gateway URL")
        }
        return uri
    }

    private fun effectivePort(uri: URI): Int =
        if (uri.port != -1) uri.port else if (uri.scheme.equals("https", true)) 443 else 80

    private fun validateExportBase(base: String): String {
        val requested = parseValidBaseUri(base)
        if (!BuildConfig.DEBUG) {
            val configured = parseValidBaseUri(BuildConfig.GATEWAY_URL)
            if (!requested.scheme.equals(configured.scheme, ignoreCase = true) ||
                !requested.host.equals(configured.host, ignoreCase = true) ||
                effectivePort(requested) != effectivePort(configured) ||
                (requested.rawPath ?: "").trimEnd('/') != (configured.rawPath ?: "").trimEnd('/')) {
                throw ExportValidationException("Export URL does not match configured gateway")
            }
        }
        return requested.toASCIIString().trimEnd('/')
    }

    @ReactMethod
    fun download(base: String, bearer: String, promise: Promise) = runOnWorker(promise) {
        var directory: File? = null
        var readingNetwork = false
        try {
            val safeBase = validateExportBase(base)
            if (bearer.isBlank() || bearer.any { it <= ' ' || it.code == 127 }) {
                throw ExportValidationException("Invalid authorization token")
            }
            val url = URL("$safeBase/v1/me/export")
            val connection = url.openConnection() as HttpURLConnection
            try {
                connection.instanceFollowRedirects = false
                connection.useCaches = false
                connection.connectTimeout = 15000
                connection.readTimeout = 60000
                connection.setRequestProperty("Accept", "application/json")
                connection.setRequestProperty("Authorization", "Bearer $bearer")
                readingNetwork = true
                val status = connection.responseCode
                val result = Arguments.createMap().apply { putInt("status", status) }
                if (status == 200) {
                    val contentType = connection.contentType?.substringBefore(';')?.trim()?.lowercase(Locale.ROOT)
                    if (contentType != "application/json") {
                        readingNetwork = false
                        throw ExportValidationException("Unexpected export content type")
                    }
                    val contentLength = connection.contentLengthLong
                    if (contentLength > MAX_EXPORT_BYTES) {
                        readingNetwork = false
                        throw ExportValidationException("Export exceeds size limit")
                    }
                    val id = UUID.randomUUID().toString()
                    val target = File(root, id)
                    directory = target
                    root.listFiles()?.filter { System.currentTimeMillis() - it.lastModified() > 86400000L }
                        ?.forEach { it.deleteRecursively() }
                    connection.inputStream.use { input ->
                        if (!target.mkdirs()) {
                            readingNetwork = false
                            throw IOException("Cannot create export directory")
                        }
                        val date = SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).format(Date())
                        File(target, "becutit-du-lieu-$date.json").outputStream().buffered().use { output ->
                            val buffer = ByteArray(8192)
                            var total = 0L
                            while (true) {
                                val count = input.read(buffer)
                                if (count < 0) break
                                total += count
                                if (total > MAX_EXPORT_BYTES) {
                                    readingNetwork = false
                                    throw ExportValidationException("Export exceeds size limit")
                                }
                                output.write(buffer, 0, count)
                            }
                        }
                    }
                    result.putString("id", id)
                }
                promise.resolve(result)
            } finally {
                connection.disconnect()
            }
        } catch (error: Exception) {
            directory?.deleteRecursively()
            promise.reject(if (error is IOException && readingNetwork) "E_EXPORT_NETWORK" else "E_EXPORT", error)
        }
    }

    @ReactMethod
    fun share(id: String, promise: Promise) {
        val activity = context.currentActivity
        if (activity == null) {
            promise.reject("E_EXPORT", "No active activity")
            return
        }
        activity.runOnUiThread {
            try {
                require(UUID.fromString(id).toString() == id)
                val rootDir = root.canonicalFile
                val exportDir = File(root, id).canonicalFile
                require(exportDir.parentFile == rootDir && exportDir.isDirectory)
                val file = checkNotNull(exportDir.listFiles()?.singleOrNull())
                val canonicalFile = file.canonicalFile
                require(canonicalFile.parentFile == exportDir && canonicalFile.isFile &&
                    canonicalFile.extension.equals("json", ignoreCase = true))
                val uri = FileProvider.getUriForFile(context, "${context.packageName}.account-export", canonicalFile)
                val send = Intent(Intent.ACTION_SEND).apply {
                    type = "application/json"
                    putExtra(Intent.EXTRA_STREAM, uri)
                    clipData = ClipData.newRawUri(canonicalFile.name, uri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                val chooser = Intent.createChooser(send, null).apply {
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                activity.startActivity(chooser)
                promise.resolve(null)
            } catch (error: Exception) {
                promise.reject("E_EXPORT", error)
            }
        }
    }

    @ReactMethod
    fun clear(includeLocalMedia: Boolean, promise: Promise) = runOnWorker(promise) {
        try {
            check(root.deleteRecursively())
            if (!includeLocalMedia) {
                promise.resolve(null)
                return@runOnWorker
            }
            check(File(context.cacheDir, "study-camera").deleteRecursively())
            context.cacheDir.listFiles()?.filter {
                it.isFile && listOf("cutit-upload-", "cutit-voice-", "cutit-record-").any(it.name::startsWith)
            }?.forEach { check(it.delete() || !it.exists()) }
            main.post {
                runCatching {
                    val clipboard = context.getSystemService(ClipboardManager::class.java) ?: return@post
                    val label = clipboard.primaryClipDescription?.label?.toString()
                    if (label?.startsWith("Bé Cu Tít ") == true) {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) clipboard.clearPrimaryClip()
                        else clipboard.setPrimaryClip(ClipData.newPlainText("", ""))
                    }
                }
            }
            promise.resolve(null)
        } catch (error: Exception) {
            promise.reject("E_EXPORT", "Could not remove local account files", error)
        }
    }

    override fun invalidate() {
        worker.shutdown()
        super.invalidate()
    }

    private companion object {
        const val MAX_EXPORT_BYTES = 50L * 1024 * 1024
    }
}
