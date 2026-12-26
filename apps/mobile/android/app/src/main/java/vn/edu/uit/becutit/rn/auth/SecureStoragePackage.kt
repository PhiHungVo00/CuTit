package vn.edu.uit.becutit.rn.auth

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PersistableBundle
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import vn.edu.uit.becutit.rn.BuildConfig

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
    )

    private fun secretKey(create: Boolean): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        check(create) { "Session key unavailable" }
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

    private fun runStorage(promise: Promise, action: () -> Any?) {
        try {
            promise.resolve(synchronized(lock) { action() })
        } catch (_: Exception) {
            promise.reject("E_SECURE_STORAGE", "Secure session storage unavailable")
        }
    }

    @ReactMethod
    fun get(key: String, promise: Promise) = runStorage(promise) {
        val stored = prefs.getString(key, null) ?: return@runStorage null
        val (iv, data) = stored.split(':', limit = 2)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, secretKey(false), GCMParameterSpec(128, decode(iv)))
        cipher.updateAAD(key.toByteArray(Charsets.UTF_8))
        String(cipher.doFinal(decode(data)), Charsets.UTF_8)
    }

    @ReactMethod
    fun set(key: String, value: String, promise: Promise) = runStorage(promise) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, secretKey(true))
        cipher.updateAAD(key.toByteArray(Charsets.UTF_8))
        val encrypted = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
        check(prefs.edit().putString(key, encode(cipher.iv) + ":" + encode(encrypted)).commit())
        null
    }

    @ReactMethod
    fun remove(key: String, promise: Promise) = runStorage(promise) {
        check(prefs.edit().remove(key).commit())
        null
    }

    @ReactMethod
    fun copySensitive(value: String) {
        val main = Handler(Looper.getMainLooper())
        main.post {
            val clipboard = context.getSystemService(ClipboardManager::class.java)
            val copyId = java.util.UUID.randomUUID().toString()
            val label = "Bé Cu Tít " + copyId
            val clip = ClipData.newPlainText(label, value)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                clip.description.extras = PersistableBundle().apply {
                    putBoolean("android.content.extra.IS_SENSITIVE", true)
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
        val lock = Any()
    }
}
