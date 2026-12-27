package vn.edu.uit.becutit.rn.auth

import android.os.CancellationSignal
import androidx.core.content.ContextCompat
import androidx.credentials.CredentialManager
import androidx.credentials.CredentialManagerCallback
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException
import androidx.credentials.exceptions.GetCredentialUnsupportedException
import androidx.credentials.exceptions.NoCredentialException
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import vn.edu.uit.becutit.rn.BuildConfig

/**
 * Đăng nhập Google bằng Android Credential Manager (không dùng secret key phía client).
 * Web Client ID lấy từ BuildConfig.GOOGLE_WEB_CLIENT_ID (gradle property `googleWebClientId`
 * hoặc env `GOOGLE_WEB_CLIENT_ID` / `VITE_GOOGLE_WEB_CLIENT_ID`). Thiếu ⇒ isConfigured = false, nút bị ẩn.
 * Không bao giờ ghi log ID token hay email.
 */
class GoogleSignInModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {

    @Volatile
    private var activeCancellation: CancellationSignal? = null

    override fun getName() = "CuTitGoogleSignIn"

    override fun getConstants(): Map<String, Any> = mapOf(
        "webClientId" to BuildConfig.GOOGLE_WEB_CLIENT_ID,
    )

    @ReactMethod
    fun isConfigured(promise: Promise) {
        promise.resolve(BuildConfig.GOOGLE_WEB_CLIENT_ID.isNotBlank())
    }

    @ReactMethod
    fun signIn(nonce: String, promise: Promise) {
        val clientId = BuildConfig.GOOGLE_WEB_CLIENT_ID.trim()
        if (clientId.isEmpty()) {
            promise.reject("google_not_configured", "Google sign-in is not configured")
            return
        }
        val cleanNonce = nonce.trim()
        if (cleanNonce.isEmpty()) {
            promise.reject("failed", "Missing nonce")
            return
        }
        val activity = context.currentActivity
        if (activity == null || activity.isFinishing || activity.isDestroyed) {
            promise.reject("failed", "No active activity")
            return
        }
        val option = GetGoogleIdOption.Builder()
            .setServerClientId(clientId)
            .setNonce(cleanNonce)
            .setFilterByAuthorizedAccounts(false)
            .setAutoSelectEnabled(false)
            .build()
        val request = GetCredentialRequest.Builder()
            .addCredentialOption(option)
            .build()
        val cancellation = CancellationSignal()
        activeCancellation?.cancel()
        activeCancellation = cancellation

        val manager = CredentialManager.create(activity)
        val executor = ContextCompat.getMainExecutor(activity)
        manager.getCredentialAsync(
            activity,
            request,
            cancellation,
            executor,
            object : CredentialManagerCallback<GetCredentialResponse, GetCredentialException> {
                override fun onResult(result: GetCredentialResponse) {
                    if (activeCancellation === cancellation) activeCancellation = null
                    val credential = result.credential
                    if (credential is CustomCredential &&
                        credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
                    ) {
                        try {
                            val token = GoogleIdTokenCredential.createFrom(credential.data).idToken
                            if (token.isNotBlank()) {
                                promise.resolve(token)
                            } else {
                                promise.reject("failed", "Empty Google ID token")
                            }
                        } catch (_: Exception) {
                            promise.reject("failed", "Invalid Google credential")
                        }
                    } else {
                        promise.reject("failed", "Unexpected credential type")
                    }
                }

                override fun onError(e: GetCredentialException) {
                    if (activeCancellation === cancellation) activeCancellation = null
                    val code = when (e) {
                        is GetCredentialCancellationException -> "cancelled"
                        is NoCredentialException -> "no_account"
                        is GetCredentialProviderConfigurationException,
                        is GetCredentialUnsupportedException,
                        -> "unavailable"
                        else -> "failed"
                    }
                    promise.reject(code, "Google sign-in failed")
                }
            },
        )
    }

    override fun invalidate() {
        activeCancellation?.cancel()
        activeCancellation = null
        super.invalidate()
    }
}
