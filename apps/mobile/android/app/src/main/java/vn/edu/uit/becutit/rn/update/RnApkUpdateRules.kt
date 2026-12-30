package vn.edu.uit.becutit.rn.update

import java.io.InputStream
import java.io.OutputStream
import java.net.URI
import java.security.MessageDigest
import java.util.Locale

/** Pure checks shared by the bridge and local tests. Nothing here grants install permission. */
internal object RnApkUpdateRules {
    const val PACKAGE_NAME = "vn.edu.uit.becutit"
    // Same published single production cert as scripts/verify-rn-apk-release.mjs.
    const val RELEASE_CERT_SHA256 = "a4bb2dff036097982f9f7d83bae524c2ea457cd40c41aa45d16eb23dd4e9776d"
    private const val MAX_BUILD = 2_000_000_000L
    private const val MAX_APK_BYTES = 200_000_000L
    const val SPACE_MARGIN = 64L * 1024 * 1024
    private val shaPattern = Regex("[a-fA-F0-9]{64}")
    private val idPattern = Regex("[A-Za-z0-9_-]{1,128}")
    private val versionPattern = Regex("(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,2})\\.(0|[1-9][0-9]{0,2})")
    private val assetPath = Regex("/github-production-release-asset-[a-f0-9]+/[0-9]+/[A-Za-z0-9_-]+")

    data class Receipt(val requestId: String, val url: String, val sha256: String, val sizeBytes: Long,
                       val build: Long, val version: String)

    class Failure(val code: String) : Exception(code)

    fun validId(value: String) = idPattern.matches(value)
    fun normalizeSha(value: String): String? =
        value.takeIf { shaPattern.matches(it) }?.lowercase(Locale.ROOT)

    fun versionToBuild(version: String): Long? {
        val m = versionPattern.matchEntire(version) ?: return null
        val (x, y, z) = m.destructured
        val build = x.toLong() * 1_000_000 + y.toLong() * 1_000 + z.toLong()
        return build.takeIf { it in 1..MAX_BUILD }
    }

    fun canonicalUrl(version: String) =
        "https://github.com/PhiHungVo00/CuTit/releases/download/rn-v${version}/becutit-rn-${version}.apk"

    fun receipt(requestId: String, url: String, sha256: String, sizeBytes: Long,
                build: Long, version: String, runningBuild: Long): Receipt {
        val sha = normalizeSha(sha256) ?: throw Failure("invalid_args")
        if (!validId(requestId) || sizeBytes !in 1..MAX_APK_BYTES ||
            versionToBuild(version) != build || build <= runningBuild || runningBuild <= 0 ||
            url != canonicalUrl(version)) throw Failure("invalid_args")
        return Receipt(requestId, url, sha, sizeBytes, build, version)
    }

    /** GitHub's signed release-asset redirect may contain a short-lived query. Never log it. */
    fun redirect(current: URI, location: String): URI {
        if (location.length !in 1..8192 || location.any { it.isWhitespace() || it.isISOControl() || it == '\\' })
            throw Failure("url_not_allowed")
        val next = try { current.resolve(URI(location)) } catch (_: Exception) { throw Failure("url_not_allowed") }
        if (next.scheme != "https" || next.rawAuthority != "release-assets.githubusercontent.com" ||
            next.userInfo != null || next.port != -1 || next.fragment != null ||
            !assetPath.matches(next.rawPath.orEmpty()) || next.rawQuery.isNullOrEmpty())
            throw Failure("url_not_allowed")
        return next
    }

    fun pinnedExactly(signers: List<String>): Boolean =
        signers.size == 1 && signers.single() == RELEASE_CERT_SHA256

    fun production(debug: Boolean, fixture: Boolean, packageName: String, signers: List<String>): Boolean =
        !debug && !fixture && packageName == PACKAGE_NAME && pinnedExactly(signers)

    fun validArchive(runningBuild: Long, receipt: Receipt, packageName: String, build: Long,
                     version: String?, debug: Boolean, installedSigners: List<String>,
                     archiveSigners: List<String>): Boolean =
        runningBuild > 0 && build > runningBuild && build == receipt.build &&
            version == receipt.version && packageName == PACKAGE_NAME && !debug &&
            pinnedExactly(installedSigners) && pinnedExactly(archiveSigners) && archiveSigners == installedSigners

    fun hasSpace(freeBytes: Long, sizeBytes: Long): Boolean =
        sizeBytes in 1..MAX_APK_BYTES && freeBytes >= sizeBytes + SPACE_MARGIN

    fun digest(bytes: ByteArray): String = hashHex(MessageDigest.getInstance("SHA-256").digest(bytes))

    private fun hashHex(bytes: ByteArray): String =
        bytes.joinToString("") { (it.toInt() and 0xff).toString(16).padStart(2, '0') }

    /** Hard byte cap before writing any surplus, then exact SHA-256 and length; check cancellation on every chunk. */
    fun copyVerified(input: InputStream, output: OutputStream?, receipt: Receipt,
                     check: () -> Unit = {}, progress: (Long) -> Unit = {}) {
        val hash = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(64 * 1024)
        var count = 0L
        while (true) {
            check()
            val read = input.read(buffer)
            if (read == -1) break
            if (read == 0) throw Failure("verify_failed")
            if (read.toLong() > receipt.sizeBytes - count) throw Failure("verify_failed")
            hash.update(buffer, 0, read)
            output?.write(buffer, 0, read)
            count += read
            progress(count)
        }
        check()
        if (count != receipt.sizeBytes || hashHex(hash.digest()) != receipt.sha256)
            throw Failure("verify_failed")
    }
}
