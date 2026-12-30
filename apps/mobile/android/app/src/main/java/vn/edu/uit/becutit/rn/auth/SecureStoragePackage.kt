package vn.edu.uit.becutit.rn.auth

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PersistableBundle
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.security.keystore.UserNotAuthenticatedException
import android.util.Base64
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import org.json.JSONObject
import java.security.InvalidAlgorithmParameterException
import java.security.InvalidKeyException
import java.security.KeyStore
import java.security.UnrecoverableEntryException
import java.security.UnrecoverableKeyException
import javax.crypto.AEADBadTagException
import javax.crypto.BadPaddingException
import javax.crypto.Cipher
import javax.crypto.IllegalBlockSizeException
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import vn.edu.uit.becutit.rn.BuildConfig
import vn.edu.uit.becutit.rn.migration.LegacyMigrationPolicy

class SecureStoragePackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
        listOf(SecureStorageModule(reactContext))

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
        emptyList()
}

class SecureStorageModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {
    private val prefs = context.getSharedPreferences("cutit_secure_storage", Context.MODE_PRIVATE)

    override fun getName() = "CuTitSecureStorage"

    override fun getConstants(): Map<String, Any> = mapOf(
        "gatewayUrl" to BuildConfig.GATEWAY_URL,
        "debugBuild" to BuildConfig.DEBUG,
        "versionCode" to BuildConfig.VERSION_CODE,
        "versionName" to BuildConfig.VERSION_NAME,
    )

    private class SessionStorageResetException(cause: Throwable? = null) :
        Exception("Session storage reset; please sign in again", cause)

    private class MissingSessionKeyException : Exception("Session key unavailable")

    private fun secretKey(create: Boolean): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = store.getKey(KEY_ALIAS, null)
        if (existing is SecretKey) return existing
        if (existing != null || !create) throw MissingSessionKeyException()
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(KeyGenParameterSpec.Builder(
                KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
            ).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build())
            generateKey()
        }
    }

    private fun isPermanentKeyError(err: Throwable): Boolean = when (err) {
        is MissingSessionKeyException,
        is UnrecoverableKeyException,
        is UnrecoverableEntryException,
        is KeyPermanentlyInvalidatedException,
        is InvalidAlgorithmParameterException -> true
        is InvalidKeyException -> err !is UserNotAuthenticatedException
        else -> false
    }

    private fun isPermanentDecryptError(err: Throwable): Boolean = when (err) {
        is AEADBadTagException,
        is BadPaddingException,
        is IllegalBlockSizeException -> true
        else -> false
    }

    private fun isMalformedDataError(err: Throwable): Boolean = when (err) {
        is IllegalArgumentException,
        is IndexOutOfBoundsException -> true
        else -> false
    }

    private fun deleteSessionKey() {
        runCatching {
            val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            if (store.containsAlias(KEY_ALIAS)) {
                store.deleteEntry(KEY_ALIAS)
            }
        }
    }

    private fun resetCorruptEntryAndKey(key: String, deleteKey: Boolean) {
        prefs.edit().remove(key).putBoolean(RESET_PREFIX + key, true).commit()
        if (deleteKey) deleteSessionKey()
    }

    private fun encrypt(key: String, value: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, secretKey(true))
        cipher.updateAAD(key.toByteArray(Charsets.UTF_8))
        val encrypted = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
        return encode(cipher.iv) + ":" + encode(encrypted)
    }

    private fun runStorage(promise: Promise, action: () -> Any?) {
        try {
            promise.resolve(synchronized(lock) { action() })
        } catch (_: SessionStorageResetException) {
            promise.reject("E_SECURE_STORAGE_RESET", "Session storage reset; please sign in again")
        } catch (_: Exception) {
            promise.reject("E_SECURE_STORAGE", "Secure session storage unavailable")
        }
    }

    private fun requireValidKey(key: String) {
        require(key.isNotBlank() && !key.startsWith(RESET_PREFIX) && key != LEGACY_RECEIPT) { "Invalid storage key" }
    }

    // Internal-only migration, sharing the existing storage lock, key alias and AES-GCM AAD.
    // Inspecting a target for migration never invokes the normal corrupt-entry/key reset path.
    internal fun legacySessionState(owner: String, credential: String): LegacyMigrationPolicy.TargetState = synchronized(lock) {
        val exists = prefs.contains(AUTH_KEY)
        val reset = prefs.getBoolean(RESET_PREFIX + AUTH_KEY, false)
        val receipt = prefs.getString(LEGACY_RECEIPT, null)
        val exact = if (exists && !reset && receipt == owner) {
            runCatching { decrypt(AUTH_KEY, checkNotNull(prefs.getString(AUTH_KEY, null))) == credential }.getOrDefault(false)
        } else false
        LegacyMigrationPolicy.targetState(exists, reset, receipt, owner, exact)
    }

    internal fun installLegacySession(owner: String, credential: String) = synchronized(lock) {
        when (legacySessionState(owner, credential)) {
            LegacyMigrationPolicy.TargetState.INSTALLED -> Unit
            LegacyMigrationPolicy.TargetState.CONFLICT -> error("Legacy session target unavailable")
            LegacyMigrationPolicy.TargetState.EMPTY -> {
                val encrypted = encrypt(AUTH_KEY, credential)
                // The non-public receipt and encrypted auth are durable in one commit. A logout
                // removes only auth; the receipt prevents replay even if the outer journal is pending.
                check(prefs.edit().putString(AUTH_KEY, encrypted).putString(LEGACY_RECEIPT, owner).commit())
                check(legacySessionState(owner, credential) == LegacyMigrationPolicy.TargetState.INSTALLED)
            }
        }
    }

    // Hold the existing auth lock for the narrow owner-bound managed-media operation. No raw
    // credential is returned or logged; never reset the key or repair a session here.
    internal fun <T> withVerifiedOwner(owner: String, action: () -> T): T = synchronized(lock) {
        check(LegacyMigrationPolicy.validOwner(owner) && !prefs.getBoolean(RESET_PREFIX + AUTH_KEY, false))
        val stored = checkNotNull(prefs.getString(AUTH_KEY, null))
        val auth = JSONObject(decrypt(AUTH_KEY, stored))
        check(auth.opt("userId") == owner && (auth.opt("refreshToken") as? String)?.length?.let { it in 20..200 } == true)
        action()
    }

    private fun decrypt(key: String, stored: String): String {
        val parts = stored.split(':', limit = 2)
        if (parts.size != 2) throw IllegalArgumentException("Malformed secure storage entry")
        val iv = decode(parts[0])
        val data = decode(parts[1])
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, secretKey(false), GCMParameterSpec(128, iv))
        cipher.updateAAD(key.toByteArray(Charsets.UTF_8))
        return String(cipher.doFinal(data), Charsets.UTF_8)
    }

    @ReactMethod
    fun get(key: String, promise: Promise) = runStorage(promise) {
        requireValidKey(key)
        val stored = prefs.getString(key, null)
        if (stored == null) {
            if (prefs.getBoolean(RESET_PREFIX + key, false)) {
                throw SessionStorageResetException()
            }
            return@runStorage null
        }
        try {
            decrypt(key, stored)
        } catch (err: Exception) {
            when {
                isPermanentKeyError(err) || isPermanentDecryptError(err) -> {
                    resetCorruptEntryAndKey(key, deleteKey = true)
                    throw SessionStorageResetException(err)
                }
                isMalformedDataError(err) -> {
                    resetCorruptEntryAndKey(key, deleteKey = false)
                    throw SessionStorageResetException(err)
                }
                else -> throw err
            }
        }
    }

    @ReactMethod
    fun set(key: String, value: String, promise: Promise) = runStorage(promise) {
        requireValidKey(key)
        val encrypted = try {
            encrypt(key, value)
        } catch (err: Exception) {
            if (!isPermanentKeyError(err)) throw err
            deleteSessionKey()
            encrypt(key, value)
        }
        check(
            prefs.edit()
                .putString(key, encrypted)
                .remove(RESET_PREFIX + key)
                .commit(),
        )
        null
    }

    @ReactMethod
    fun remove(key: String, promise: Promise) = runStorage(promise) {
        requireValidKey(key)
        check(prefs.edit().remove(key).remove(RESET_PREFIX + key).commit())
        null
    }

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun randomUuid(): String = java.util.UUID.randomUUID().toString()

    @ReactMethod
    fun copySensitive(value: String) {
        val main = Handler(Looper.getMainLooper())
        main.post {
            val clipboard = context.getSystemService(ClipboardManager::class.java) ?: return@post
            val copyId = java.util.UUID.randomUUID().toString()
            val label = "Bé Cu Tít " + copyId
            val clip = ClipData.newPlainText(label, value)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                val sensitiveKey = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    android.content.ClipDescription.EXTRA_IS_SENSITIVE
                } else {
                    "android.content.extra.IS_SENSITIVE"
                }
                clip.description.extras = PersistableBundle().apply {
                    putBoolean(sensitiveKey, true)
                }
            }
            clipboard.setPrimaryClip(clip)
            main.postDelayed({
                // Hệ điều hành có thể chặn đọc clipboard khi app chạy nền.
                runCatching {
                    if (clipboard.primaryClipDescription?.label?.toString() == label) {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) clipboard.clearPrimaryClip()
                        else clipboard.setPrimaryClip(ClipData.newPlainText("", ""))
                    }
                }
            }, 60_000)
        }
    }

    private fun encode(bytes: ByteArray) = Base64.encodeToString(bytes, Base64.NO_WRAP)
    private fun decode(value: String) = Base64.decode(value, Base64.NO_WRAP)

    private companion object {
        const val KEY_ALIAS = "cutit_session_v1"
        const val AUTH_KEY = "becutit.auth"
        const val LEGACY_RECEIPT = "__cutit_legacy_import_receipt_v1__"
        const val RESET_PREFIX = "__corrupt_reset__:"
        val lock = Any()
    }
}
