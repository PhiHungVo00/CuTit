package vn.edu.uit.becutit.rn.media

import java.security.MessageDigest
import java.util.Locale

/** Exact Gateway media allowlist and local managed identity. No arbitrary path or URI is a ref. */
internal object OutboxMediaPolicy {
    const val MAX_OWNER_ITEMS = 200
    const val SNIFF_BYTES = 4100
    const val IMAGE_MAX = 2L * 1024 * 1024
    const val VOICE_MAX = 3L * 1024 * 1024
    private val uuid = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
    private val hex = Regex("^[0-9a-f]{64}$")
    private val refPattern = Regex("^v1_[0-9a-f]{64}$")
    private val uploadName = Regex("^cutit-upload-[0-9a-fA-F-]{36}\\.jpg$")
    private val voiceName = Regex("^cutit-voice-[0-9a-fA-F-]{36}\\.(m4a|webm|ogg)$")
    private val mp4Brands = setOf("isom", "iso2", "iso3", "iso4", "iso5", "iso6", "iso7", "iso8", "iso9", "mp41", "mp42", "mp71", "avc1", "M4V ", "M4VH", "M4VP", "dash", "MSNV", "f4v ", "3gp4", "3gp5", "3gp6", "3gp7", "3g2a", "M4A ")

    data class Key(val ownerId: String, val cid: String, val clientMsgId: String) {
        init { require(validUuid(ownerId) && validUuid(cid) && validUuid(clientMsgId)) }
        val ownerDigest get() = digest(ownerId)
        val rowDigest get() = digest("$cid\u0000$clientMsgId")
    }

    data class ManagedRef(val ref: String, val sha256: String, val size: Long, val type: String, val name: String)

    fun validUuid(value: String) = uuid.matches(value)
    fun validHex(value: String) = hex.matches(value)
    fun validRef(value: String) = refPattern.matches(value)
    fun hexDigest(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it.toInt() and 0xff) }
    fun digest(value: String) = hexDigest(MessageDigest.getInstance("SHA-256").digest(value.toByteArray(Charsets.UTF_8)))

    fun normalizedMime(raw: String): String = when (val value = raw.substringBefore(';').trim().lowercase(Locale.ROOT)) {
        "audio/m4a", "audio/x-m4a" -> "audio/mp4"
        "image/jpeg", "image/png", "image/webp", "audio/mp4", "audio/webm", "audio/ogg" -> value
        else -> error("Unsupported managed attachment")
    }
    fun maxBytes(type: String) = if (normalizedMime(type).startsWith("image/")) IMAGE_MAX else VOICE_MAX
    fun validSize(type: String, bytes: Long) = bytes in 1..maxBytes(type)

    fun pickedNameAllowed(name: String, type: String): Boolean {
        val mime = normalizedMime(type)
        if (mime == "image/jpeg" && uploadName.matches(name)) return validUuid(name.removePrefix("cutit-upload-").removeSuffix(".jpg"))
        val ext = when (mime) { "audio/mp4" -> "m4a"; "audio/webm" -> "webm"; "audio/ogg" -> "ogg"; else -> return false }
        return voiceName.matches(name) && name.endsWith(".$ext") && validUuid(name.removePrefix("cutit-voice-").removeSuffix(".$ext"))
    }

    fun safeName(raw: String, type: String): String {
        val trimmed = raw.trim()
        if (trimmed.length in 1..120 && trimmed != "." && trimmed != ".." && trimmed.none { it == '/' || it == '\\' || it.isISOControl() || it in '\u202A'..'\u202E' || it in '\u2066'..'\u2069' }) {
            // Match durable JS ledger's strict safe basename; never encode paths in metadata.
            val ascii = trimmed.replace(Regex("[^A-Za-z0-9_.-]"), "_")
            if (ascii.isNotEmpty() && ascii != "." && ascii != "..") return ascii
        }
        return when (normalizedMime(type)) {
            "image/jpeg" -> "photo.jpg"; "image/png" -> "photo.png"; "image/webp" -> "photo.webp"
            "audio/webm" -> "voice.webm"; "audio/ogg" -> "voice.ogg"; else -> "voice.m4a"
        }
    }

    fun reference(key: Key, sha: String, size: Long, type: String): String {
        require(validHex(sha) && validSize(type, size))
        return "v1_" + digest("${key.ownerId}\u0000${key.cid}\u0000${key.clientMsgId}\u0000$sha\u0000$size\u0000${normalizedMime(type)}")
    }

    /** Mirrors exact content signature allowlist currently used by Gateway chat attachments. */
    fun sniff(head: ByteArray): String? {
        fun prefix(vararg values: Int) = head.size >= values.size && values.indices.all { (head[it].toInt() and 0xff) == values[it] }
        fun text(start: Int, end: Int) = if (head.size >= end) String(head, start, end - start, Charsets.ISO_8859_1) else ""
        if (text(0, 4) == "OggS") return "audio/ogg"
        if (prefix(0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a)) return "image/png"
        if (prefix(0xff,0xd8,0xff)) return "image/jpeg"
        if (text(0, 4) == "RIFF" && text(8, 12) == "WEBP") return "image/webp"
        if (text(4, 8) == "ftyp" && text(8, 12) in mp4Brands) return "audio/mp4"
        if (prefix(0x1a,0x45,0xdf,0xa3) && text(0, minOf(head.size,64)).contains("webm")) return "audio/webm"
        return null
    }
}
