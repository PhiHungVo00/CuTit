package vn.edu.uit.becutit.rn.migration

import android.content.Context
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.bridge.WritableArray
import org.json.JSONArray
import org.json.JSONObject
import vn.edu.uit.becutit.rn.BuildConfig
import vn.edu.uit.becutit.rn.auth.SecureStorageModule
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean

/** One-time legacy extraction before JS loads auth, stores or sync. No session secret crosses this bridge. */
class LegacyMigrationModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    private val journal = context.getSharedPreferences("cutit_legacy_migration_v1", Context.MODE_PRIVATE)
    private val secure = SecureStorageModule(context)
    private val reading = AtomicBoolean(false)
    @Volatile private var proofOwner: String? = null
    @Volatile private var proofDigest: ByteArray? = null
    @Volatile private var proofRetainedChat = false
    @Volatile private var proofRetainedFeedback = false
    @Volatile private var proofRetainedUnownedSocial = 0
    @Volatile private var proofRetainedUnownedDrafts = 0

    override fun getName() = "CuTitLegacyMigration"

    private fun enabled() = LegacyMigrationPolicy.enabled(BuildConfig.DEBUG, BuildConfig.APPLICATION_ID, BuildConfig.MIGRATION_FIXTURE)

    private class LegacyAuth(val owner: String, val kind: String, val credential: String)

    // Only the Capacitor Preferences auth key. Validate and normalize the exact stored-auth schema
    // before keeping it in native memory or writing it to the existing encrypted store.
    private fun oldAuth(): LegacyAuth? {
        val raw = context.getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE).getString("becutit.auth", null) ?: return null
        require(raw.length in 1..16_384)
        val input = JSONObject(raw)
        val owner = input.get("userId") as? String ?: error("legacy owner")
        val refresh = input.get("refreshToken") as? String ?: error("legacy session")
        require(LegacyMigrationPolicy.validOwner(owner) && refresh.length in 20..200 && refresh.none { it.isWhitespace() || it.isISOControl() })
        val recovery = if (input.isNull("recoveryCode")) null else (input.get("recoveryCode") as? String ?: error("legacy recovery"))
        if (recovery != null) require(recovery.length <= 40 && recovery.replace("-", "").length == 16 && recovery.replace("-", "").all { it in RECOVERY_ALPHABET })
        val kind = if (!input.has("kind")) "guest" else (input.get("kind") as? String ?: error("legacy kind"))
        require(kind == "guest" || kind == "account")
        val clean = JSONObject().put("userId", owner).put("refreshToken", refresh)
            .put("recoveryCode", recovery ?: JSONObject.NULL).put("kind", kind)
        if (input.has("providers")) {
            val providers = input.get("providers") as? JSONArray ?: error("legacy providers")
            require(providers.length() <= 3)
            for (i in 0 until providers.length()) require(providers.get(i) in listOf("google", "password", "email"))
            clean.put("providers", providers)
        }
        return LegacyAuth(owner, kind, clean.toString())
    }

    private fun flag(value: JSONObject, key: String): Boolean {
        if (!value.has(key)) return false
        return value.get(key) as? Boolean ?: error("legacy flag")
    }

    private fun draftCount(value: JSONObject): Int {
        // The offline reader must attest to a count, not a raw draft map/name/value.
        val raw = value.get("retainedUnownedDraftCount")
        val count = when (raw) {
            is Int -> raw.toLong()
            is Long -> raw
            else -> error("legacy draft count")
        }
        require(LegacyMigrationPolicy.validRetainedDraftCount(count))
        return count.toInt()
    }

    private fun result(status: String, reason: String? = null): WritableMap = Arguments.createMap().apply {
        putString("status", status)
        if (reason != null) putString("reason", reason)
    }

    private fun digest(auth: LegacyAuth): ByteArray = MessageDigest.getInstance("SHA-256").digest(auth.credential.toByteArray(Charsets.UTF_8))

    private fun proofMatches(auth: LegacyAuth): Boolean = proofOwner == auth.owner &&
        proofDigest?.let { MessageDigest.isEqual(it, digest(auth)) } == true

    // Only the sanitized, native-validated owned queue envelope reaches this converter.
    private fun jsonMap(json: JSONObject): WritableMap = Arguments.createMap().apply {
        val keys = json.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            when (val value = json.get(key)) {
                is String -> putString(key, value)
                is Boolean -> putBoolean(key, value)
                is Number -> putDouble(key, value.toDouble())
                is JSONObject -> putMap(key, jsonMap(value))
                is JSONArray -> putArray(key, jsonArray(value))
                JSONObject.NULL -> putNull(key)
                else -> error("legacy queue value")
            }
        }
    }
    private fun jsonArray(json: JSONArray): WritableArray = Arguments.createArray().apply {
        for (i in 0 until json.length()) when (val value = json.get(i)) {
            is String -> pushString(value)
            is Boolean -> pushBoolean(value)
            is Number -> pushDouble(value.toDouble())
            is JSONObject -> pushMap(jsonMap(value))
            is JSONArray -> pushArray(jsonArray(value))
            JSONObject.NULL -> pushNull()
            else -> error("legacy queue value")
        }
    }

    private fun sourceHasWebView(): Boolean = File(context.applicationInfo.dataDir, "app_webview").isDirectory

    @ReactMethod
    fun read(promise: Promise) {
        if (!enabled()) { promise.resolve(result("none")); return }
        if (!reading.compareAndSet(false, true)) { promise.reject("E_LEGACY_MIGRATION_BUSY", "Legacy migration is busy"); return }
        proofOwner = null
        proofDigest = null
        proofRetainedChat = false
        proofRetainedFeedback = false
        proofRetainedUnownedSocial = 0
        proofRetainedUnownedDrafts = 0
        fun finish(value: WritableMap) {
            reading.set(false)
            promise.resolve(value)
        }
        try {
            val state = journal.getString(STATUS, null)
            if (state == COMPLETE) {
                // Immutable original migrated owner, deliberately independent of any current
                // signed-in/guest account. JS uses it to verify its durable completion journal.
                val completedOwner = journal.getString(OWNER, null)
                if (completedOwner == null || !LegacyMigrationPolicy.validOwner(completedOwner)) {
                    finish(result("blocked", "legacy-completed-owner-unknown")); return
                }
                finish(result("complete").apply {
                    putString("ownerId", completedOwner)
                    putBoolean("retainedChatHistory", journal.getBoolean(RETAINED_CHAT, false))
                    putBoolean("retainedFeedbackDraft", journal.getBoolean(RETAINED_FEEDBACK, false))
                    putInt("retainedUnownedSocialCount", journal.getInt(RETAINED_UNOWNED_SOCIAL, 0))
                    putInt("retainedUnownedDraftCount", journal.getInt(RETAINED_UNOWNED_DRAFTS, 0))
                })
                return
            }
            if (state != null && state != IN_PROGRESS) { finish(result("blocked", "invalid-legacy-journal")); return }
            val auth = oldAuth()
            if (state == IN_PROGRESS && (auth == null || journal.getString(OWNER, null) != auth.owner)) {
                finish(result("blocked", "legacy-owner-changed")); return
            }
            if (!sourceHasWebView()) {
                finish(if (auth == null && state == null) result("none") else result("blocked", "legacy-webview-unavailable")); return
            }
            if (auth != null) {
                val target = secure.legacySessionState(auth.owner, auth.credential)
                if (target == LegacyMigrationPolicy.TargetState.CONFLICT || (state == null && target != LegacyMigrationPolicy.TargetState.EMPTY)) {
                    finish(result("blocked", "legacy-target-exists")); return
                }
            }
            LegacyWebViewReader(context).read(auth?.owner) snapshotRead@ { snapshot ->
                try {
                    if (snapshot == null || snapshot.opt("ok") != true) { finish(result("blocked", "legacy-origin-unavailable")); return@snapshotRead }
                    val pending = flag(snapshot, "retainedSocialPending")
                    val unowned = flag(snapshot, "retainedUnownedSocial")
                    val chats = flag(snapshot, "retainedChatHistory")
                    val feedback = flag(snapshot, "retainedFeedbackDraft")
                    val retainedDrafts = draftCount(snapshot)
                    if (auth == null) {
                        // Require the reader's explicit key-name-only classification. A missing
                        // or inconsistent flag is malformed, never permission to proceed.
                        val any = snapshot.get("any") as? Boolean ?: error("legacy ownerless classification")
                        val ownerSensitive = snapshot.get("ownerSensitive") as? Boolean ?: error("legacy ownerless classification")
                        require(!ownerSensitive || any)
                        val hasPrivate = LegacyMigrationPolicy.ownerlessHasPrivate(ownerSensitive, pending || unowned, chats, feedback, retainedDrafts)
                        // Device-only source remains untouched in the old WebView. No credential,
                        // migration journal, ownerId or imported records are created by "none".
                        finish(if (hasPrivate) result("blocked", "legacy-owner-unknown") else result("none")); return@snapshotRead
                    }
                    val values = snapshot.getJSONObject("values")
                    val keys = values.keys().asSequence().toList()
                    require(keys.size <= LegacyMigrationPolicy.MAX_KEYS)
                    val legacy = Arguments.createMap()
                    var total = 0
                    for (key in keys) {
                        require(LegacyMigrationPolicy.allowedKey(key))
                        val value = values.get(key) as? String ?: error("legacy value")
                        total += value.length
                        require(value.length <= LegacyMigrationPolicy.MAX_VALUE_CHARS && total <= LegacyMigrationPolicy.MAX_TOTAL_CHARS)
                        legacy.putString(key, value)
                    }
                    val sync = if (values.has("becutit.sync")) JSONObject(values.getString("becutit.sync")) else null
                    val syncOwner = if (sync == null || sync.isNull("owner")) null else (sync.get("owner") as? String ?: error("legacy sync owner"))
                    val mergeFrom = if (sync == null || sync.isNull("mergeFrom")) null else (sync.get("mergeFrom") as? String ?: error("legacy merge owner"))
                    val authOnly = LegacyMigrationPolicy.pristineAuthOnly(keys, sync == null, pending || unowned, chats || feedback)
                    if (!authOnly && (sync == null || !LegacyMigrationPolicy.ownsSnapshot(auth.owner, syncOwner, flag(sync, "replacePending"), mergeFrom, flag(sync, "signOutPending")))) {
                        finish(result("blocked", "legacy-owner-unconfirmed")); return@snapshotRead
                    }
                    fun ready(envelope: JSONObject?) {
                        try {
                            val retainedUnowned = envelope?.getInt("retainedUnownedCount") ?: 0
                            val unsupported = envelope?.getInt("retainedUnknownCount") ?: 0
                            if (unsupported > 0 || ((pending || unowned) && envelope == null)) {
                                finish(result("blocked", "legacy-social-recovery-required").apply {
                                    putInt("retainedUnknownSocialCount", maxOf(1, unsupported))
                                    putInt("retainedUnownedSocialCount", retainedUnowned)
                                    putBoolean("retainedChatHistory", chats)
                                    putBoolean("retainedFeedbackDraft", feedback)
                                    putInt("retainedUnownedDraftCount", retainedDrafts)
                                }); return
                            }
                            // Recheck source identity after all asynchronous readonly reads/staging.
                            // Never expose any legacy auth bytes or any unowned queue contents.
                            val current = oldAuth()
                            if (current == null || current.owner != auth.owner || current.credential != auth.credential) {
                                finish(result("blocked", "legacy-owner-changed")); return
                            }
                            if (state == IN_PROGRESS && journal.getInt(RETAINED_UNOWNED_SOCIAL, 0) != retainedUnowned) {
                                finish(result("blocked", "legacy-social-retained-count-changed")); return
                            }
                            if (state == IN_PROGRESS && journal.getInt(RETAINED_UNOWNED_DRAFTS, 0) != retainedDrafts) {
                                finish(result("blocked", "legacy-draft-retained-count-changed")); return
                            }
                            proofDigest = digest(auth)
                            proofOwner = auth.owner
                            proofRetainedChat = chats
                            proofRetainedFeedback = feedback
                            proofRetainedUnownedSocial = retainedUnowned
                            proofRetainedUnownedDrafts = retainedDrafts
                            finish(result(if (state == IN_PROGRESS) "inProgress" else "ready").apply {
                                putString("ownerId", auth.owner)
                                putString("kind", auth.kind)
                                putBoolean("authOnly", authOnly)
                                putMap("legacy", legacy)
                                putBoolean("retainedChatHistory", chats)
                                putBoolean("retainedFeedbackDraft", feedback)
                                putInt("retainedUnownedDraftCount", retainedDrafts)
                                if (envelope != null) putMap("legacySocialOutbox", jsonMap(envelope))
                            })
                        } catch (_: Exception) { finish(result("blocked", "legacy-social-recovery-required")) }
                    }
                    // The initial native owner match above is mandatory before even opening the
                    // exact owned IndexedDB row. The second offline reader also rechecks owner and
                    // transitions in the same original source, never reads generic/foreign values.
                    if (pending || unowned) LegacyOwnedOutboxReader(context).read(auth.owner, pending, unowned, ::ready)
                    else ready(null)
                } catch (_: Exception) { finish(result("blocked", "legacy-snapshot-invalid")) }
            }
        } catch (_: Exception) { finish(result("blocked", "legacy-storage-unavailable")) }
    }

    /** Called only AFTER JS has validated and durably staged owner-matched records. */
    @ReactMethod
    fun stageAuth(ownerId: String, promise: Promise) {
        try {
            check(enabled() && !reading.get() && proofOwner == ownerId && LegacyMigrationPolicy.validOwner(ownerId))
            val auth = checkNotNull(oldAuth())
            check(auth.owner == ownerId && proofMatches(auth))
            val state = journal.getString(STATUS, null)
            check(state == null || (state == IN_PROGRESS && journal.getString(OWNER, null) == ownerId))
            val target = secure.legacySessionState(ownerId, auth.credential)
            check(target != LegacyMigrationPolicy.TargetState.CONFLICT && (state != null || target == LegacyMigrationPolicy.TargetState.EMPTY))
            // Across process death: journal first, then encrypted auth + receipt in one secure commit.
            // Re-entry validates the same source owner and the exact receipt, never an unrelated target.
            check(journal.edit().putString(STATUS, IN_PROGRESS).putString(OWNER, ownerId)
                .putBoolean(RETAINED_CHAT, proofRetainedChat).putBoolean(RETAINED_FEEDBACK, proofRetainedFeedback)
                .putInt(RETAINED_UNOWNED_SOCIAL, proofRetainedUnownedSocial)
                .putInt(RETAINED_UNOWNED_DRAFTS, proofRetainedUnownedDrafts).commit())
            secure.installLegacySession(ownerId, auth.credential)
            promise.resolve(null)
        } catch (_: Exception) { promise.reject("E_LEGACY_MIGRATION", "Legacy session migration not completed") }
    }

    /** Called only AFTER the mapper verifies all durable writes. Original source remains untouched. */
    @ReactMethod
    fun complete(ownerId: String, promise: Promise) {
        try {
            check(enabled() && !reading.get() && proofOwner == ownerId)
            val auth = checkNotNull(oldAuth())
            check(auth.owner == ownerId && proofMatches(auth) && journal.getString(OWNER, null) == ownerId)
            check(journal.getString(STATUS, null) == IN_PROGRESS)
            check(secure.legacySessionState(ownerId, auth.credential) == LegacyMigrationPolicy.TargetState.INSTALLED)
            check(journal.edit().putString(STATUS, COMPLETE).commit())
            proofOwner = null
            proofDigest = null
            promise.resolve(null)
        } catch (_: Exception) { promise.reject("E_LEGACY_MIGRATION", "Legacy migration not completed") }
    }

    private companion object {
        const val STATUS = "status"
        const val OWNER = "owner"
        const val IN_PROGRESS = "in-progress"
        const val COMPLETE = "complete"
        const val RETAINED_CHAT = "retained-chat-history"
        const val RETAINED_FEEDBACK = "retained-feedback-draft"
        const val RETAINED_UNOWNED_SOCIAL = "retained-unowned-social-count"
        const val RETAINED_UNOWNED_DRAFTS = "retained-unowned-draft-count"
        const val RECOVERY_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
    }
}
