package vn.edu.uit.becutit.rn.migration

/** Fixed scope: no arbitrary key, path, origin or user identifier can be requested by JS. */
internal object LegacyMigrationPolicy {
    const val ORIGIN = "https://localhost"
    const val BASE_URL = "$ORIGIN/__cutit_legacy_migration_v1__/"
    const val MAX_VALUE_CHARS = 2_000_000
    const val MAX_TOTAL_CHARS = 4_000_000
    const val MAX_KEYS = 128
    val fixedKeys = listOf(
        "becutit.learner", "becutit.progress", "becutit.device", "becutit.sync",
        "becutit.welcome", "becutit.learner-tour", "becutit.theme", "becutit.toneGym",
    )
    val deviceOnlyKeys = setOf("becutit.device", "becutit.theme", "becutit.welcome", "becutit.learner-tour")
    // This entire namespace lacks an immutable owner. Count names only, never values.
    const val DRAFT_PREFIX = "cutit:phien-do:v1:"
    const val MAX_RETAINED_DRAFT_COUNT = Int.MAX_VALUE
    private val ownerPattern = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")

    // loadDataWithBaseURL reaches shouldInterceptRequest as a main-frame data: request. Answering it
    // with the blocked response replaces our own document, so its origin check can never pass and
    // every upgrade would be held back. Everything else stays blocked.
    fun ownDocument(mainFrame: Boolean, scheme: String?) = mainFrame && scheme.equals("data", ignoreCase = true)

    fun validOwner(owner: String) = ownerPattern.matches(owner)
    fun allowedKey(key: String) = key in fixedKeys
    fun retainedDraftKey(key: String) = key.startsWith(DRAFT_PREFIX)
    fun validRetainedDraftCount(count: Long) = count in 0L..MAX_RETAINED_DRAFT_COUNT.toLong()
    fun enabled(debug: Boolean, appId: String, fixture: Boolean) = !debug &&
        (appId == "vn.edu.uit.becutit" || (fixture && appId == "vn.edu.uit.becutit.migrationfixture"))

    fun ownsSnapshot(authOwner: String, syncOwner: String?, replacePending: Boolean, mergeFrom: String?, signOutPending: Boolean) =
        validOwner(authOwner) && syncOwner == authOwner && !replacePending && mergeFrom == null && !signOutPending

    // Auth-only is safe only if every owner-sensitive source is strictly absent. A present sync
    // record without an owner (even an apparent default) needs its own validated recovery path.
    // Unowned draft counts are not raw owner-sensitive source keys and do not prevent auth-only.
    fun pristineAuthOnly(keys: Collection<String>, syncAbsent: Boolean, retainedSocial: Boolean, retainedChat: Boolean) =
        syncAbsent && !retainedSocial && !retainedChat && keys.all { it in deviceOnlyKeys }

    // No authenticated owner: device-only keys are safe to leave opaque in the original
    // WebView. Any learner/sync/tone data or retained private queue/history/draft must
    // stay in the existing hold-for-recovery path, never be assigned a new owner.
    fun ownerlessHasPrivate(ownerSensitive: Boolean, retainedSocial: Boolean, retainedChat: Boolean,
                            retainedFeedback: Boolean, retainedDraftCount: Int): Boolean {
        require(validRetainedDraftCount(retainedDraftCount.toLong()))
        return ownerSensitive || retainedSocial || retainedChat || retainedFeedback || retainedDraftCount > 0
    }

    // A receipt is written with the encrypted credential in the same secure-store commit. If it
    // survives a logout or a storage reset, no old plaintext credential can ever be reinstalled.
    fun targetState(hasCredential: Boolean, hasReset: Boolean, receipt: String?, owner: String, exactCredential: Boolean): TargetState = when {
        hasReset -> TargetState.CONFLICT
        hasCredential && receipt == owner && exactCredential -> TargetState.INSTALLED
        !hasCredential && receipt == null -> TargetState.EMPTY
        else -> TargetState.CONFLICT
    }

    enum class TargetState { EMPTY, INSTALLED, CONFLICT }
}
