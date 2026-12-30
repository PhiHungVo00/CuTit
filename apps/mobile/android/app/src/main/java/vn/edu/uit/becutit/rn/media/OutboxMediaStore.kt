package vn.edu.uit.becutit.rn.media

import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.security.MessageDigest
import java.util.Properties
import vn.edu.uit.becutit.rn.media.OutboxMediaPolicy.Key
import vn.edu.uit.becutit.rn.media.OutboxMediaPolicy.ManagedRef

/** App-private, non-backup managed bytes. Identity is owner + conversation + message, never an arbitrary URI. */
internal class OutboxMediaStore(baseDirectory: File) {
    private val base = baseDirectory.canonicalFile
    private val rootName = "cutit-social-outbox-media-v1"
    data class Resolved(val file: File, val meta: ManagedRef)
    private data class Content(val sha: String, val size: Long, val type: String)

    private fun child(parent: File, name: String): File {
        require(name.isNotEmpty() && name != "." && name != ".." && !name.contains('/') && !name.contains('\\'))
        val file = File(parent, name).canonicalFile
        check(file.parentFile == parent.canonicalFile && file.name == name) { "Managed path unavailable" }
        return file
    }
    private fun folder(parent: File, name: String, create: Boolean): File {
        val dir = child(parent, name)
        if (create && !dir.exists()) check(dir.mkdir())
        if (dir.exists()) check(dir.isDirectory)
        return dir
    }
    private fun root(create: Boolean) = folder(base, rootName, create)
    private fun ownerDir(key: Key, create: Boolean) = folder(root(create), key.ownerDigest, create)
    private fun ownerDir(ownerId: String, create: Boolean): File {
        require(OutboxMediaPolicy.validUuid(ownerId))
        return folder(root(create), OutboxMediaPolicy.digest(ownerId), create)
    }
    private fun rowDir(key: Key, create: Boolean): File {
        val owner = ownerDir(key, create)
        val dir = child(owner, key.rowDigest)
        if (create && !dir.exists()) {
            val entries = owner.listFiles() ?: error("Managed owner unavailable")
            check(entries.size < OutboxMediaPolicy.MAX_OWNER_ITEMS) { "Managed queue full" }
            check(dir.mkdir())
        }
        if (dir.exists()) check(dir.isDirectory)
        return dir
    }
    private fun boundedContent(input: InputStream, declaredSize: Long, type: String, output: FileOutputStream? = null): Content {
        require(OutboxMediaPolicy.validSize(type, declaredSize))
        val digest = MessageDigest.getInstance("SHA-256")
        val head = ByteArrayOutputStream(OutboxMediaPolicy.SNIFF_BYTES)
        val buffer = ByteArray(8192)
        var size = 0L
        while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            check(count > 0)
            size += count
            check(size <= declaredSize)
            digest.update(buffer, 0, count)
            val remaining = OutboxMediaPolicy.SNIFF_BYTES - head.size()
            if (remaining > 0) head.write(buffer, 0, minOf(remaining, count))
            output?.write(buffer, 0, count)
        }
        check(size == declaredSize && OutboxMediaPolicy.sniff(head.toByteArray()) == type) { "Managed content mismatch" }
        return Content(OutboxMediaPolicy.hexDigest(digest.digest()), size, type)
    }

    private fun readMeta(dir: File, key: Key): ManagedRef? {
        val file = child(dir, META)
        if (!file.exists()) return null
        check(file.isFile && file.length() in 1..8192)
        val p = Properties().apply { file.inputStream().use { load(it) } }
        val type = checkNotNull(p.getProperty("type"))
        check(type == OutboxMediaPolicy.normalizedMime(type))
        val sha = checkNotNull(p.getProperty("sha256"))
        val size = checkNotNull(p.getProperty("size")).toLong()
        val name = checkNotNull(p.getProperty("name"))
        val ref = checkNotNull(p.getProperty("ref"))
        check(OutboxMediaPolicy.validRef(ref) && ref == OutboxMediaPolicy.reference(key, sha, size, type))
        check(name == OutboxMediaPolicy.safeName(name, type))
        return ManagedRef(ref, sha, size, type, name)
    }
    private fun writeMeta(dir: File, meta: ManagedRef) {
        val target = child(dir, META)
        check(!target.exists())
        val temporary = File.createTempFile("meta-", ".part", dir)
        try {
            val props = Properties().apply { setProperty("ref", meta.ref); setProperty("sha256", meta.sha256); setProperty("size", meta.size.toString()); setProperty("type", meta.type); setProperty("name", meta.name) }
            FileOutputStream(temporary).use { props.store(it, null); it.fd.sync() }
            check(temporary.renameTo(target))
        } finally { if (temporary.exists()) temporary.delete() }
    }
    private fun verifyPayload(file: File, meta: ManagedRef) {
        check(file.isFile && file.length() == meta.size)
        val actual = file.inputStream().use { boundedContent(it, meta.size, meta.type) }
        check(actual.sha == meta.sha256) { "Managed checksum mismatch" }
    }

    /** Never deletes/moves the source. Stage exact bytes; same row+content retries are idempotent. */
    fun stage(key: Key, rawType: String, size: Long, name: String, source: () -> InputStream): ManagedRef = synchronized(lock) {
        val type = OutboxMediaPolicy.normalizedMime(rawType)
        require(OutboxMediaPolicy.validSize(type, size))
        val dir = rowDir(key, true)
        var temporary: File? = null
        try {
            check(dir.usableSpace > size + RESERVE_BYTES) { "Insufficient managed storage" }
            val candidate = File.createTempFile("payload-", ".part", dir)
            temporary = candidate
            val content = FileOutputStream(candidate).use { output ->
                source().use { input -> boundedContent(input, size, type, output) }.also { output.fd.sync() }
            }
            val meta = ManagedRef(OutboxMediaPolicy.reference(key, content.sha, size, type), content.sha, size, type, OutboxMediaPolicy.safeName(name, type))
            val payload = child(dir, PAYLOAD)
            val saved = readMeta(dir, key)
            if (saved != null) {
                // Never overwrite a durable queued message with different bytes or metadata.
                check(saved == meta)
                verifyPayload(payload, saved)
                return@synchronized saved
            }
            if (payload.exists()) {
                // Crash after atomic payload rename before metadata commit: verify exact bytes.
                verifyPayload(payload, meta)
            } else check(candidate.renameTo(payload))
            writeMeta(dir, meta)
            check(readMeta(dir, key) == meta)
            verifyPayload(payload, meta)
            meta
        } finally {
            temporary?.let { if (it.exists()) it.delete() }
            if (dir.list()?.isEmpty() == true) dir.delete()
        }
    }

    fun resolve(key: Key, ref: String, sha: String, size: Long, rawType: String): Resolved = synchronized(lock) {
        require(OutboxMediaPolicy.validRef(ref) && OutboxMediaPolicy.validHex(sha))
        val type = OutboxMediaPolicy.normalizedMime(rawType)
        val dir = rowDir(key, false)
        val saved = checkNotNull(readMeta(dir, key)) { "Managed attachment missing" }
        check(saved.ref == ref && saved.sha256 == sha && saved.size == size && saved.type == type)
        val payload = child(dir, PAYLOAD)
        verifyPayload(payload, saved)
        Resolved(payload, saved)
    }

    fun remove(key: Key, ref: String) = synchronized(lock) {
        require(OutboxMediaPolicy.validRef(ref))
        val dir = rowDir(key, false)
        if (!dir.exists()) return@synchronized
        val saved = readMeta(dir, key)
        val payload = child(dir, PAYLOAD)
        // A missing metadata file with retained payload may be an interrupted staging operation.
        if (saved == null) { check(!payload.exists()); if (dir.list()?.isEmpty() == true) dir.delete(); return@synchronized }
        check(saved.ref == ref)
        if (payload.exists()) { verifyPayload(payload, saved); check(payload.delete()) }
        check(child(dir, META).delete())
        if (dir.list()?.isEmpty() == true) dir.delete()
    }

    /** Explicit owner-only clear. No recursive or broad path delete, no unowned/foreign paths. */
    fun clearOwner(ownerId: String) = synchronized(lock) {
        val owner = ownerDir(ownerId, false)
        if (!owner.exists()) return@synchronized
        val rows = owner.list() ?: error("Managed owner unavailable")
        // Preflight all exact managed names/paths before deleting anything; preserve unknown content.
        for (row in rows) {
            check(OutboxMediaPolicy.validHex(row))
            val dir = child(owner, row)
            check(dir.isDirectory)
            for (name in dir.list() ?: error("Managed row unavailable")) {
                check(name == PAYLOAD || name == META || TEMP_PATTERN.matches(name))
                check(child(dir, name).isFile)
            }
        }
        for (row in rows) {
            val dir = child(owner, row)
            for (name in dir.list() ?: error("Managed row unavailable")) check(child(dir, name).delete())
            check(dir.delete())
        }
        check(owner.delete())
    }

    private companion object {
        val lock = Any()
        const val PAYLOAD = "payload.bin"
        const val META = "meta.properties"
        const val RESERVE_BYTES = 32L * 1024 * 1024
        val TEMP_PATTERN = Regex("^(payload|meta)-[A-Za-z0-9_-]{1,80}\\.part$")
    }
}
