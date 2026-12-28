package vn.edu.uit.becutit.rn.update

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.StatFs
import android.os.SystemClock
import android.provider.Settings
import androidx.core.content.pm.PackageInfoCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import com.facebook.react.bridge.WritableMap
import com.facebook.react.common.LifecycleState
import vn.edu.uit.becutit.rn.BuildConfig
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.lang.ref.WeakReference
import java.net.URI
import java.util.UUID
import java.util.concurrent.Executors
import javax.net.ssl.HttpsURLConnection

private const val CALLBACK_ACTION = "vn.edu.uit.becutit.rn.update.INSTALL_STATUS"
private const val NONCE = "cutit.install.nonce"
private const val PREFS = "rn-apk-update-session"
private const val SAVED_SESSION = "own-session"
private const val SAVED_NONCE = "own-nonce"
private const val DOWNLOAD_TIMEOUT = 30 * 60 * 1000L
private const val INSTALL_CALLBACK_TIMEOUT = 60 * 1000L

/**
 * Production-only self updater. The UI supplies a freshly checked RN-channel receipt, not a path or
 * an install intent. An APK is accepted only after independent native byte, package/version and
 * installed/published signer checks. Installation always requires an explicit OS confirmation.
 * No downloaded filename, redirect query, exception text or certificate data is exposed to JS.
 */
class RnApkUpdateModule(private val react: ReactApplicationContext) : ReactContextBaseJavaModule(react) {
    private val pm = react.packageManager
    private val io = Executors.newSingleThreadExecutor()
    private val handler = Handler(Looper.getMainLooper())
    private val lock = Any()
    private val updatesDir = File(react.noBackupFilesDir, "rn-apk-updates")
    private val prefs = react.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    @Volatile private var destroyed = false
    private var current: Job? = null

    private class Job(val receipt: RnApkUpdateRules.Receipt, val file: File) {
        @Volatile var status = "downloading"
        @Volatile var bytes = 0L
        @Volatile var code: String? = null
        @Volatile var ticket: String? = null
        @Volatile var cancelled = false
        @Volatile var connection: HttpsURLConnection? = null
        @Volatile var installing = false
        @Volatile var sessionId = -1
        var nonce: String? = null
        var callback: PendingIntent? = null
        var confirm: Promise? = null
    }

    private data class Device(val version: String, val build: Long, val signers: List<String>,
                              val debug: Boolean, val profile: String, val supported: Boolean)

    override fun getName() = "RnApkUpdate"

    override fun initialize() {
        super.initialize()
        // Never start network or installation during app startup. Only clean our own stale private data.
        if (device().supported) {
            synchronized(registryLock) { owner = WeakReference(this) }
            io.execute {
                // Orphan files cannot authorize an install after process/bridge restart.
                updatesDir.listFiles()?.filter { it.isFile && tempName.matches(it.name) }?.forEach { it.delete() }
                val id = prefs.getInt(SAVED_SESSION, -1)
                if (id >= 0) abandonOwnSession(id)
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun signingFlags(): Int = if (Build.VERSION.SDK_INT >= 28)
        PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES

    @Suppress("DEPRECATION")
    private fun signers(info: PackageInfo): List<String> {
        val signatures = if (Build.VERSION.SDK_INT >= 28) {
            val signing = info.signingInfo ?: return emptyList()
            if (signing.hasMultipleSigners()) return emptyList()
            signing.apkContentsSigners
        } else info.signatures
        return signatures?.map { RnApkUpdateRules.digest(it.toByteArray()) } ?: emptyList()
    }

    @Suppress("DEPRECATION")
    private fun device(): Device {
        val debug = BuildConfig.DEBUG || (react.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
        val profile = when {
            BuildConfig.MIGRATION_FIXTURE -> "migration-fixture"
            debug -> "debug"
            react.packageName == RnApkUpdateRules.PACKAGE_NAME &&
                BuildConfig.APPLICATION_ID == RnApkUpdateRules.PACKAGE_NAME -> "production"
            else -> "unsupported"
        }
        return try {
            val info = pm.getPackageInfo(react.packageName, signingFlags())
            val certs = signers(info)
            val build = PackageInfoCompat.getLongVersionCode(info)
            Device(info.versionName.orEmpty(), build, certs, debug, profile,
                !destroyed && profile == "production" && build > 0 &&
                    RnApkUpdateRules.production(debug, BuildConfig.MIGRATION_FIXTURE, react.packageName, certs))
        } catch (_: Exception) {
            Device("", 0L, emptyList(), debug, profile, false)
        }
    }

    private fun supportedDevice(): Device = device().also {
        if (!it.supported) throw RnApkUpdateRules.Failure("unsupported")
    }

    private fun foregroundActivity(): Activity? = react.currentActivity?.takeIf {
        !it.isFinishing && !it.isDestroyed && react.lifecycleState == LifecycleState.RESUMED
    }

    private fun map(status: String, bytes: Long = 0L, total: Long = 0L,
                    ticket: String? = null, code: String? = null): WritableMap =
        Arguments.createMap().apply {
            putString("status", status)
            putDouble("downloadedBytes", bytes.toDouble())
            putDouble("totalBytes", total.toDouble())
            if (ticket != null) putString("ticket", ticket)
            if (code != null) putString("code", code)
        }

    private fun snapshot(job: Job): WritableMap =
        map(job.status, job.bytes, job.receipt.sizeBytes, if (job.status == "verified") job.ticket else null, job.code)

    private fun failure(code: String) = map("failed", code = code)

    private fun readString(data: ReadableMap, key: String): String {
        if (!data.hasKey(key) || data.getType(key) != ReadableType.String) throw RnApkUpdateRules.Failure("invalid_args")
        return data.getString(key) ?: throw RnApkUpdateRules.Failure("invalid_args")
    }

    private fun readLong(data: ReadableMap, key: String): Long {
        if (!data.hasKey(key) || data.getType(key) != ReadableType.Number) throw RnApkUpdateRules.Failure("invalid_args")
        val n = data.getDouble(key)
        if (!n.isFinite() || n < 1 || n > 9_007_199_254_740_991.0 || n != n.toLong().toDouble())
            throw RnApkUpdateRules.Failure("invalid_args")
        return n.toLong()
    }

    @ReactMethod
    fun getDeviceInfo(promise: Promise) {
        val d = device()
        promise.resolve(Arguments.createMap().apply {
            putString("packageName", react.packageName)
            putString("releaseProfile", d.profile)
            putDouble("build", d.build.toDouble())
            putString("version", d.version)
            putBoolean("debugBuild", d.debug)
            putBoolean("supported", d.supported)
        })
    }

    @ReactMethod
    fun getStatus(requestId: String, promise: Promise) {
        promise.resolve(synchronized(lock) {
            val job = current?.takeIf { it.receipt.requestId == requestId }
            if (job == null) map("idle") else snapshot(job)
        })
    }

    private fun check(job: Job, deadline: Long) {
        if (destroyed || job.cancelled || Thread.currentThread().isInterrupted)
            throw RnApkUpdateRules.Failure("cancelled")
        if (SystemClock.elapsedRealtime() >= deadline) throw RnApkUpdateRules.Failure("network")
    }

    private fun network(allowMetered: Boolean): Network {
        val cm = react.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val net = cm.activeNetwork ?: throw RnApkUpdateRules.Failure("network")
        val caps = cm.getNetworkCapabilities(net) ?: throw RnApkUpdateRules.Failure("network")
        if (!caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET))
            throw RnApkUpdateRules.Failure("network")
        if (!allowMetered && (!caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) ||
                (Build.VERSION.SDK_INT >= 28 && !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_ROAMING))))
            throw RnApkUpdateRules.Failure("metered")
        return net
    }

    /** Re-check the selected default network before every read; no silent handover to paid data. */
    private fun checkNetwork(net: Network, allowMetered: Boolean) {
        if (network(allowMetered) != net) throw RnApkUpdateRules.Failure("network")
    }

    @ReactMethod
    fun startDownload(data: ReadableMap, allowMetered: Boolean, promise: Promise) {
        try {
            val dev = supportedDevice()
            if (foregroundActivity() == null) throw RnApkUpdateRules.Failure("not_foreground")
            val receipt = RnApkUpdateRules.receipt(readString(data, "requestId"), readString(data, "url"),
                readString(data, "sha256"), readLong(data, "sizeBytes"), readLong(data, "build"),
                readString(data, "version"), dev.build)
            synchronized(lock) {
                val old = current
                if (old != null && (old.status == "downloading" || old.installing || old.sessionId >= 0)) {
                    promise.resolve(if (old.receipt == receipt) snapshot(old) else failure("busy"))
                    return
                }
                if (old != null && old.status == "verified" && old.receipt == receipt &&
                    old.file.isFile && old.ticket != null) {
                    promise.resolve(snapshot(old))
                    return
                }
                old?.file?.delete()
                val job = Job(receipt, File(updatesDir, "update-${UUID.randomUUID()}.apk"))
                current = job
                try { io.execute { download(job, allowMetered) } } catch (_: Exception) {
                    settleDownload(job, "failed")
                }
                promise.resolve(snapshot(job))
            }
        } catch (e: RnApkUpdateRules.Failure) {
            promise.resolve(failure(e.code))
        } catch (_: Exception) {
            promise.resolve(failure("failed"))
        }
    }

    private fun download(job: Job, allowMetered: Boolean) {
        val deadline = SystemClock.elapsedRealtime() + DOWNLOAD_TIMEOUT
        val receipt = job.receipt
        try {
            supportedDevice()
            check(job, deadline)
            if ((!updatesDir.isDirectory && !updatesDir.mkdirs()) || !updatesDir.isDirectory ||
                !RnApkUpdateRules.hasSpace(StatFs(updatesDir.absolutePath).availableBytes, receipt.sizeBytes))
                throw RnApkUpdateRules.Failure("storage")
            val net = network(allowMetered)
            var uri = URI(receipt.url)
            var redirects = 0
            while (true) {
                check(job, deadline)
                checkNetwork(net, allowMetered)
                val c = net.openConnection(uri.toURL()) as? HttpsURLConnection
                    ?: throw RnApkUpdateRules.Failure("url_not_allowed")
                job.connection = c
                try {
                    c.instanceFollowRedirects = false
                    c.useCaches = false
                    c.requestMethod = "GET"
                    c.connectTimeout = 20_000
                    c.readTimeout = 20_000
                    c.setRequestProperty("Accept", "application/octet-stream")
                    c.setRequestProperty("Accept-Encoding", "identity")
                    val status = c.responseCode
                    if (status in listOf(301, 302, 303, 307, 308)) {
                        if (++redirects > 3) throw RnApkUpdateRules.Failure("url_not_allowed")
                        uri = RnApkUpdateRules.redirect(uri, c.getHeaderField("Location").orEmpty())
                        continue
                    }
                    if (status != 200) throw RnApkUpdateRules.Failure("network")
                    val encoding = c.getHeaderField("Content-Encoding")
                    if (encoding != null && !encoding.equals("identity", ignoreCase = true))
                        throw RnApkUpdateRules.Failure("verify_failed")
                    val contentLength = c.contentLengthLong
                    if (contentLength >= 0 && contentLength != receipt.sizeBytes)
                        throw RnApkUpdateRules.Failure("verify_failed")
                    checkNetwork(net, allowMetered)
                    c.inputStream.use { input ->
                        FileOutputStream(job.file).use { out ->
                            RnApkUpdateRules.copyVerified(input, out, receipt, {
                                check(job, deadline)
                                checkNetwork(net, allowMetered)
                            }) { job.bytes = it }
                            out.fd.sync()
                        }
                    }
                    break
                } finally {
                    job.connection = null
                    c.disconnect()
                }
            }
            check(job, deadline)
            verifyArchive(job)
            synchronized(lock) {
                check(job, deadline)
                if (current !== job) throw RnApkUpdateRules.Failure("cancelled")
                job.ticket = UUID.randomUUID().toString()
                job.status = "verified"
            }
        } catch (e: RnApkUpdateRules.Failure) {
            settleDownload(job, e.code)
        } catch (_: java.io.IOException) {
            val code = try {
                if (job.cancelled) "cancelled" else if (StatFs(updatesDir.absolutePath).availableBytes < RnApkUpdateRules.SPACE_MARGIN) "storage" else "network"
            } catch (_: Exception) { if (job.cancelled) "cancelled" else "network" }
            settleDownload(job, code)
        } catch (_: Exception) {
            settleDownload(job, if (job.cancelled) "cancelled" else "failed")
        } finally {
            if (job.status != "verified") job.file.delete()
        }
    }

    private fun settleDownload(job: Job, code: String) = synchronized(lock) {
        if (current === job) {
            job.ticket = null
            job.code = if (job.cancelled) "cancelled" else code
            job.status = when (job.code) {
                "metered" -> "metered"
                "cancelled" -> "cancelled"
                else -> "failed"
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun verifyArchive(job: Job) {
        val dev = supportedDevice()
        val receipt = job.receipt
        if (!job.file.isFile || job.file.length() != receipt.sizeBytes)
            throw RnApkUpdateRules.Failure("verify_failed")
        val archive = pm.getPackageArchiveInfo(job.file.absolutePath, signingFlags())
            ?: throw RnApkUpdateRules.Failure("verify_failed")
        val flags = archive.applicationInfo?.flags ?: throw RnApkUpdateRules.Failure("verify_failed")
        if (!RnApkUpdateRules.validArchive(dev.build, receipt, archive.packageName,
                PackageInfoCompat.getLongVersionCode(archive), archive.versionName,
                (flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0, dev.signers, signers(archive)))
            throw RnApkUpdateRules.Failure("verify_failed")
    }

    @ReactMethod
    fun cancel(requestId: String, promise: Promise) {
        val job = synchronized(lock) {
            current?.takeIf { it.receipt.requestId == requestId }?.also {
                // Once the actual system confirmation is on screen, its own Cancel action owns it.
                // A stale JS cleanup must never retract a user's OS-owned decision.
                if (it.status == "launched") {
                    promise.resolve(snapshot(it))
                    return
                }
                it.cancelled = true
                it.status = "cancelled"
                it.code = "cancelled"
                it.ticket = null
                it.confirm?.resolve(snapshot(it))
                it.confirm = null
            }
        }
        if (job == null) { promise.resolve(map("idle")); return }
        // The writer observes cancellation at most one socket read timeout later.
        // A verified idle file or pending installer session can be cleaned immediately on its worker.
        try { job.connection?.disconnect() } catch (_: Exception) { }
        try {
            io.execute {
                synchronized(lock) {
                    if (job.sessionId >= 0) abandonOwnSession(job.sessionId)
                    clearCallback(job)
                    job.file.delete()
                }
            }
        } catch (_: Exception) { job.file.delete() }
        promise.resolve(snapshot(job))
    }

    private fun canInstallNow(): Boolean = device().supported &&
        (Build.VERSION.SDK_INT < 26 || pm.canRequestPackageInstalls())

    @ReactMethod
    fun canInstall(promise: Promise) {
        promise.resolve(try { canInstallNow() } catch (_: Exception) { false })
    }

    @ReactMethod
    fun openInstallSettings(promise: Promise) {
        handler.post {
            try {
                supportedDevice()
                val activity = foregroundActivity() ?: throw RnApkUpdateRules.Failure("not_foreground")
                if (Build.VERSION.SDK_INT >= 26) {
                    activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.fromParts("package", react.packageName, null)))
                } else {
                    activity.startActivity(Intent(Settings.ACTION_SECURITY_SETTINGS))
                }
                promise.resolve(null)
            } catch (e: RnApkUpdateRules.Failure) {
                promise.reject(e.code, e.code)
            } catch (_: Exception) { promise.reject("failed", "failed") }
        }
    }

    @ReactMethod
    fun confirmInstall(data: ReadableMap, promise: Promise) {
        try {
            val dev = supportedDevice()
            if (foregroundActivity() == null) throw RnApkUpdateRules.Failure("not_foreground")
            if (!canInstallNow()) throw RnApkUpdateRules.Failure("install_not_allowed")
            val id = readString(data, "requestId")
            val ticket = readString(data, "ticket")
            val sha = RnApkUpdateRules.normalizeSha(readString(data, "sha256"))
            val build = readLong(data, "build")
            val job = synchronized(lock) {
                val found = current ?: throw RnApkUpdateRules.Failure("not_downloaded")
                if (found.status != "verified" || found.installing || found.sessionId >= 0 ||
                    found.cancelled || found.receipt.requestId != id || found.ticket != ticket ||
                    found.receipt.sha256 != sha || found.receipt.build != build || build <= dev.build)
                    throw RnApkUpdateRules.Failure("not_downloaded")
                // A ticket can be used once, and only by this exact request and byte digest.
                found.ticket = null
                found.installing = true
                found.confirm = promise
                found
            }
            try { io.execute { install(job) } } catch (_: Exception) {
                synchronized(lock) { failInstall(job, "failed") }
            }
        } catch (e: RnApkUpdateRules.Failure) {
            promise.resolve(failure(e.code))
        } catch (_: Exception) {
            promise.resolve(failure("failed"))
        }
    }

    private fun install(job: Job) {
        val deadline = SystemClock.elapsedRealtime() + DOWNLOAD_TIMEOUT
        try {
            check(job, deadline)
            if (!canInstallNow()) throw RnApkUpdateRules.Failure("install_not_allowed")
            if (!RnApkUpdateRules.hasSpace(StatFs(updatesDir.absolutePath).availableBytes, job.receipt.sizeBytes))
                throw RnApkUpdateRules.Failure("storage")
            verifyArchive(job)
            val installer = pm.packageInstaller
            val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
                setAppPackageName(RnApkUpdateRules.PACKAGE_NAME)
                setSize(job.receipt.sizeBytes)
                // Even when updating itself, the app may never request a silent install.
                if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED)
            }
            val sessionId = installer.createSession(params)
            job.sessionId = sessionId
            val nonce = UUID.randomUUID().toString()
            job.nonce = nonce
            // Persist only the ID/nonce of our own session for orphan cleanup, never an install ticket or URL.
            if (!prefs.edit().putInt(SAVED_SESSION, sessionId).putString(SAVED_NONCE, nonce).commit())
                throw RnApkUpdateRules.Failure("failed")
            installer.openSession(sessionId).use { session ->
                FileInputStream(job.file).use { input ->
                    session.openWrite("base.apk", 0, job.receipt.sizeBytes).use { out ->
                        // Verify the exact byte stream being committed, not merely an earlier hash.
                        RnApkUpdateRules.copyVerified(input, out, job.receipt, { check(job, deadline) })
                        session.fsync(out)
                    }
                }
                verifyArchive(job)
                check(job, deadline)
                if (!canInstallNow()) throw RnApkUpdateRules.Failure("install_not_allowed")
                synchronized(lock) {
                    check(job, deadline)
                    if (current !== job || foregroundActivity() == null)
                        throw RnApkUpdateRules.Failure("not_foreground")
                    val callback = Intent(react, RnApkUpdateInstallReceiver::class.java).apply {
                        action = CALLBACK_ACTION
                        setPackage(react.packageName)
                        putExtra(NONCE, nonce)
                    }
                    // Explicit non-exported component; the platform alone receives the mutable sender
                    // to provide status and its own system confirmation intent (Android 12+).
                    val flags = PendingIntent.FLAG_CANCEL_CURRENT or
                        if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
                    val pi = PendingIntent.getBroadcast(react, sessionId, callback, flags)
                    job.callback = pi
                    session.commit(pi.intentSender)
                }
            }
            job.file.delete()
            // Only an actual pending-user-action OS callback resolves the launch promise.
            handler.postDelayed({
                synchronized(lock) {
                    if (current === job && job.installing && job.confirm != null)
                        failInstall(job, "install_timeout")
                }
            }, INSTALL_CALLBACK_TIMEOUT)
        } catch (e: RnApkUpdateRules.Failure) {
            synchronized(lock) { failInstall(job, e.code) }
        } catch (_: Exception) {
            synchronized(lock) { failInstall(job, if (job.cancelled) "cancelled" else "failed") }
        }
    }

    private fun abandonOwnSession(id: Int) {
        if (id < 0) return
        try {
            val installer = pm.packageInstaller
            if (installer.getSessionInfo(id)?.appPackageName == RnApkUpdateRules.PACKAGE_NAME)
                installer.abandonSession(id)
        } catch (_: Exception) { }
        if (prefs.getInt(SAVED_SESSION, -1) == id)
            prefs.edit().remove(SAVED_SESSION).remove(SAVED_NONCE).apply()
    }

    private fun clearCallback(job: Job) {
        job.callback?.cancel()
        job.callback = null
        val id = job.sessionId
        if (prefs.getInt(SAVED_SESSION, -1) == id)
            prefs.edit().remove(SAVED_SESSION).remove(SAVED_NONCE).apply()
        job.sessionId = -1
        job.nonce = null
        job.installing = false
    }

    private fun failInstall(job: Job, code: String) {
        if (job.sessionId >= 0) abandonOwnSession(job.sessionId)
        clearCallback(job)
        job.file.delete()
        job.ticket = null
        job.status = if (job.cancelled || code == "cancelled") "cancelled" else "failed"
        job.code = if (job.status == "cancelled") "cancelled" else code
        job.confirm?.resolve(snapshot(job))
        job.confirm = null
    }

    @Suppress("DEPRECATION")
    internal fun onInstallerStatus(intent: Intent): Boolean = synchronized(lock) {
        val job = current ?: return false
        if (intent.action != CALLBACK_ACTION || job.sessionId < 0 ||
            intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1) != job.sessionId ||
            intent.getStringExtra(NONCE) != job.nonce || job.nonce == null) return false
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        when (status) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                if (job.status == "launched" && !job.cancelled) {
                    // A duplicate system status cannot retract an already open confirmation.
                    return true
                }
                if (job.cancelled || destroyed || job.confirm == null || !job.installing) {
                    failInstall(job, "cancelled")
                } else {
                    val activity = foregroundActivity()
                    val confirmation = if (Build.VERSION.SDK_INT >= 33)
                        intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
                    else intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                    if (activity == null || confirmation == null || !runCatching { canInstallNow() }.getOrDefault(false)) {
                        failInstall(job, "not_foreground")
                    } else {
                        try {
                            // The exact sealed PackageInstaller session asks the user, not our own UI.
                            activity.startActivity(confirmation)
                            job.status = "launched"
                            job.code = null
                            job.confirm?.resolve(snapshot(job))
                            job.confirm = null
                        } catch (_: Exception) { failInstall(job, "failed") }
                    }
                }
            }
            PackageInstaller.STATUS_SUCCESS -> {
                // Never claim installation from JS; the new installed version is authoritative on restart.
                if (job.status != "launched") {
                    failInstall(job, "unexpected_install_status")
                } else {
                    clearCallback(job)
                    job.file.delete()
                }
            }
            PackageInstaller.STATUS_FAILURE_ABORTED -> failInstall(job, "cancelled")
            else -> failInstall(job, "failed")
        }
        true
    }

    override fun invalidate() {
        destroyed = true
        val job = synchronized(lock) {
            current?.also {
                // Do not retract an already displayed OS confirmation merely because the RN bridge is torn down.
                if (it.status != "launched") {
                    it.cancelled = true
                    it.confirm?.resolve(map("cancelled"))
                    it.confirm = null
                }
            }
        }
        try { job?.connection?.disconnect() } catch (_: Exception) { }
        if (job != null && job.status != "launched") {
            try { io.execute { synchronized(lock) { failInstall(job, "cancelled") } } }
            catch (_: Exception) { job.file.delete() }
        }
        io.shutdown()
        synchronized(registryLock) { if (owner?.get() === this) owner = null }
        super.invalidate()
    }

    companion object {
        private val tempName = Regex("update-[a-f0-9-]{36}\\.apk")
        private val registryLock = Any()
        private var owner: WeakReference<RnApkUpdateModule>? = null

        internal fun dispatch(context: Context, intent: Intent) {
            if (intent.action != CALLBACK_ACTION || BuildConfig.DEBUG || BuildConfig.MIGRATION_FIXTURE ||
                context.packageName != RnApkUpdateRules.PACKAGE_NAME) return
            val module = synchronized(registryLock) { owner?.get() }
            if (module?.onInstallerStatus(intent) == true) return
            // Process death invalidates the user's ticket. Never launch a confirmation from a cold receiver.
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val id = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1)
            val nonce = intent.getStringExtra(NONCE)
            if (id < 0 || id != prefs.getInt(SAVED_SESSION, -1) ||
                nonce == null || nonce != prefs.getString(SAVED_NONCE, null)) return
            if (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE) ==
                PackageInstaller.STATUS_PENDING_USER_ACTION) {
                try {
                    val installer = context.packageManager.packageInstaller
                    if (installer.getSessionInfo(id)?.appPackageName == RnApkUpdateRules.PACKAGE_NAME)
                        installer.abandonSession(id)
                } catch (_: Exception) { }
            }
            prefs.edit().remove(SAVED_SESSION).remove(SAVED_NONCE).apply()
        }
    }
}

/** Explicit private receiver registered only in the release manifest, no caller-supplied actions. */
class RnApkUpdateInstallReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        RnApkUpdateModule.dispatch(context, intent)
    }
}
