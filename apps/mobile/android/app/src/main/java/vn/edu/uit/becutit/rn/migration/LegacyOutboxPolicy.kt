package vn.edu.uit.becutit.rn.migration

import vn.edu.uit.becutit.rn.media.OutboxMediaPolicy

/** Old owner-keyed queue contract; unsupported/malformed rows must remain in source, not disappear. */
internal object LegacyOutboxPolicy {
    const val MAX_ROWS = 200
    const val MAX_BODY = 4000
    const val MAX_SAFE_INTEGER = 9_007_199_254_740_991L
    const val CHUNK_BYTES = 128 * 1024
    data class MediaMeta(val width: Long?, val height: Long?, val durationMs: Long?, val waveform: List<Long>?)
    data class BlobMeta(val index: Int, val type: String, val size: Long, val name: String)
    data class Row(val cid: String, val clientMsgId: String, val kind: String, val body: String?, val status: String,
        val error: String?, val attempts: Long, val createdAt: Long, val attachmentId: String?,
        val attachmentUploadedAt: Long?, val meta: MediaMeta?, val blob: BlobMeta?)

    fun valid(row: Row): Boolean {
        if (!OutboxMediaPolicy.validUuid(row.cid) || !OutboxMediaPolicy.validUuid(row.clientMsgId) || row.status !in setOf("pending", "failed") ||
            row.attempts !in 0..MAX_SAFE_INTEGER || row.createdAt !in 0..8_640_000_000_000_000L || row.error?.let { it.length !in 1..128 } == true) return false
        if (row.attachmentId != null && !OutboxMediaPolicy.validUuid(row.attachmentId)) return false
        if (row.attachmentUploadedAt != null && (row.attachmentId == null || row.attachmentUploadedAt !in 0..MAX_SAFE_INTEGER)) return false
        if (row.kind == "text") return row.body != null && row.body.isNotBlank() && row.body.length <= MAX_BODY && row.attachmentId == null && row.blob == null && row.meta == null
        if (row.kind !in setOf("image", "voice") || row.body != null || (row.attachmentId == null && row.blob == null)) return false
        val meta = row.meta
        if (meta != null) {
            if (meta.width?.let { it !in 1L..1280L } == true || meta.height?.let { it !in 1L..1280L } == true ||
                meta.durationMs?.let { it !in 0L..120000L } == true || meta.waveform?.let { it.size > 64 || it.any { v -> v !in 0L..255L } } == true) return false
            if (row.kind == "image" && (meta.durationMs != null || meta.waveform != null)) return false
            if (row.kind == "voice" && (meta.width != null || meta.height != null)) return false
        }
        val blob = row.blob ?: return true
        if (blob.index !in 0 until MAX_ROWS) return false
        return runCatching {
            val type = OutboxMediaPolicy.normalizedMime(blob.type)
            OutboxMediaPolicy.validSize(type, blob.size) && type.startsWith(if (row.kind == "image") "image/" else "audio/")
        }.getOrDefault(false)
    }

    fun validSet(rows: List<Row>) = rows.size <= MAX_ROWS && rows.all(::valid) &&
        rows.map { it.clientMsgId }.toSet().size == rows.size &&
        rows.mapNotNull { it.blob?.index }.let { it.toSet().size == it.size }
}
