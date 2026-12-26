package vn.edu.uit.becutit.rn.account

import android.content.ClipData
import android.content.Intent
import android.content.ClipboardManager
import android.os.Build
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
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID
import java.util.concurrent.Executors
import vn.edu.uit.becutit.rn.BuildConfig

class AccountExportPackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
        listOf(AccountExportModule(context))

    override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

private class AccountExportModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {
    private val worker = Executors.newSingleThreadExecutor()
    private val root = File(context.cacheDir, "account-exports")

    override fun getName() = "CuTitAccountExport"

    @ReactMethod
    fun download(base: String, bearer: String, promise: Promise) = worker.execute {
        var directory: File? = null
        try {
            val url = URL(base.trimEnd('/') + "/v1/me/export")
            require((url.protocol == "https" || BuildConfig.DEBUG && url.protocol == "http") &&
                url.host.isNotEmpty() && url.userInfo == null && url.query == null && url.ref == null)
            val connection = url.openConnection() as HttpURLConnection
            try {
                connection.instanceFollowRedirects = false
                connection.useCaches = false
                connection.connectTimeout = 15000
                connection.readTimeout = 60000
                connection.setRequestProperty("Accept", "application/json")
                connection.setRequestProperty("Authorization", "Bearer $bearer")
                val status = connection.responseCode
                val result = Arguments.createMap().apply { putInt("status", status) }
                if (status == 200) {
                    val id = UUID.randomUUID().toString()
                    val target = File(root, id)
                    directory = target
                    root.listFiles()?.filter { System.currentTimeMillis() - it.lastModified() > 86400000L }
                        ?.forEach { it.deleteRecursively() }
                    connection.inputStream.use { input ->
                        check(target.mkdirs())
                        val date = SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).format(Date())
                        File(target, "becutit-du-lieu-$date.json").outputStream().buffered().use { output ->
                            input.copyTo(output)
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
            promise.reject(if (error is IOException && directory == null) "E_EXPORT_NETWORK" else "E_EXPORT", error)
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
                val file = checkNotNull(File(root, id).listFiles()?.singleOrNull())
                val uri = FileProvider.getUriForFile(context, "${context.packageName}.account-export", file)
                val send = Intent(Intent.ACTION_SEND).apply {
                    type = "application/json"
                    putExtra(Intent.EXTRA_STREAM, uri)
                    clipData = ClipData.newRawUri(file.name, uri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                activity.startActivity(Intent.createChooser(send, null))
                promise.resolve(null)
            } catch (error: Exception) {
                promise.reject("E_EXPORT", error)
            }
        }
    }

    @ReactMethod
    fun clear(includeLocalMedia: Boolean, promise: Promise) = worker.execute {
        try {
            check(root.deleteRecursively())
            if (!includeLocalMedia) {
                promise.resolve(null)
                return@execute
            }
            check(File(context.cacheDir, "study-camera").deleteRecursively())
            context.cacheDir.listFiles()?.filter {
                it.isFile && listOf("cutit-upload-", "cutit-voice-", "cutit-record-").any(it.name::startsWith)
            }?.forEach { check(it.delete() || !it.exists()) }
            val activity = context.currentActivity
            if (activity != null) activity.runOnUiThread {
                runCatching {
                    val clipboard = context.getSystemService(ClipboardManager::class.java)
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
}
