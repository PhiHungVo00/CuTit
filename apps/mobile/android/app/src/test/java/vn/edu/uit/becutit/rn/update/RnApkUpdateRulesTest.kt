package vn.edu.uit.becutit.rn.update

import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.net.URI

class RnApkUpdateRulesTest {
    private val data = ByteArray(150_003) { (it % 251).toByte() }
    private val sha = RnApkUpdateRules.digest(data)
    private val version = "1.0.72"
    private val url = RnApkUpdateRules.canonicalUrl(version)
    private val pin = RnApkUpdateRules.RELEASE_CERT_SHA256
    private val cert = listOf(pin)
    private val other = listOf("0".repeat(64))
    private val valid = RnApkUpdateRules.receipt("request-1", url, sha, data.size.toLong(), 1_000_072L,
        version, 1_000_071L)

    private fun rejected(code: String, block: () -> Unit) {
        try {
            block()
            fail("Expected fixed validation failure")
        } catch (e: RnApkUpdateRules.Failure) {
            assertEquals(code, e.code)
        }
    }

    @Test fun productionRequiresExactSingleCurrentSignerAndAppId() {
        assertTrue(RnApkUpdateRules.production(false, false, RnApkUpdateRules.PACKAGE_NAME, cert))
        assertFalse(RnApkUpdateRules.production(true, false, RnApkUpdateRules.PACKAGE_NAME, cert))
        assertFalse(RnApkUpdateRules.production(false, true, RnApkUpdateRules.PACKAGE_NAME, cert))
        assertFalse(RnApkUpdateRules.production(false, false, "vn.edu.uit.becutit.rn", cert))
        assertFalse(RnApkUpdateRules.production(false, false, "vn.edu.uit.becutit.migrationfixture", cert))
        listOf(emptyList(), other, listOf(pin, pin), listOf(pin, other.single())).forEach {
            assertFalse(RnApkUpdateRules.production(false, false, RnApkUpdateRules.PACKAGE_NAME, it))
        }
    }

    @Test fun versionAndReceiptMustMatchExactlyAndBeStrictlyNewer() {
        assertEquals(1_000_072L, RnApkUpdateRules.versionToBuild(version))
        assertEquals(2_000_000_000L, RnApkUpdateRules.versionToBuild("2000.0.0"))
        listOf("1.00.72", "01.0.72", "1.0.72-beta", "1.1000.0", "0.0.0", "2000.0.1", "2100.0.0", "1.0",
            "1.0.72\n", "9999.0.0").forEach { assertNull(RnApkUpdateRules.versionToBuild(it)) }
        listOf(1_000_071L, 1_000_073L, -1L).forEach { build ->
            rejected("invalid_args") {
                RnApkUpdateRules.receipt("request", url, sha, 1L, build, version, 1_000_071L)
            }
        }
        rejected("invalid_args") {
            RnApkUpdateRules.receipt("request", url, sha, 1L, 1_000_072L, version, 1_000_072L)
        }
        assertEquals(sha, RnApkUpdateRules.receipt("request_2", url, sha.uppercase(), data.size.toLong(),
            1_000_072L, version, 1_000_071L).sha256)
        listOf("", "../evil", "q?x", "a".repeat(129)).forEach { id ->
            rejected("invalid_args") {
                RnApkUpdateRules.receipt(id, url, sha, 1L, 1_000_072L, version, 1_000_071L)
            }
        }
        listOf(0L, -1L, 200_000_001L, 2L * 1024 * 1024 * 1024).forEach { size ->
            rejected("invalid_args") {
                RnApkUpdateRules.receipt("request", url, sha, size, 1_000_072L, version, 1_000_071L)
            }
        }
        assertEquals(200_000_000L, RnApkUpdateRules.receipt("request", url, sha, 200_000_000L,
            1_000_072L, version, 1_000_071L).sizeBytes)
        rejected("invalid_args") {
            RnApkUpdateRules.receipt("request", url, "x".repeat(64), 1L, 1_000_072L, version, 1_000_071L)
        }
    }

    @Test fun firstRequestMustBeExactCanonicalHttpsRelease() {
        listOf(
            url.replace("https:", "http:"), url.replace("github.com", "github.com.evil.test"),
            url.replace("github.com", "evil.test@github.com"), url.replace("github.com", "github.com:443"),
            url + "?a=1", url + "#frag", url.replace("PhiHungVo00", "other"),
            url.replace("rn-v", "v"), url.replace(".apk", ".zip"), url.replace("1.0.72.apk", "1.0.73.apk")
        ).forEach { candidate ->
            rejected("invalid_args") {
                RnApkUpdateRules.receipt("request", candidate, sha, 1L, 1_000_072L, version, 1_000_071L)
            }
        }
    }

    @Test fun redirectOnlyExactHttpsGitHubReleaseAssetHostAndPath() {
        val asset = "https://release-assets.githubusercontent.com/github-production-release-asset-2e65be/1234/a0-b1?sig=synthetic"
        assertEquals(asset, RnApkUpdateRules.redirect(URI(url), asset).toString())
        listOf(
            "http://release-assets.githubusercontent.com/github-production-release-asset-2e65be/1234/a0-b1?x=1",
            asset.replace("release-assets.githubusercontent.com", "release-assets.githubusercontent.com.evil.test"),
            asset.replace("release-assets.githubusercontent.com", "evil.test@release-assets.githubusercontent.com"),
            asset.replace("release-assets.githubusercontent.com", "release-assets.githubusercontent.com:443"),
            asset.replace("release-assets", "objects"), asset.replace("a0-b1", "../a0-b1"),
            asset.replace("a0-b1", "a0%2fb1"), asset.substringBefore("?"), asset + "#frag", asset + "\n",
            asset.replace("a0-b1", "a0\\b1"), url, "https://127.0.0.1/candidate.apk", "/candidate.apk",
            "https://[::1]/candidate.apk"
        ).forEach { rejected("url_not_allowed") { RnApkUpdateRules.redirect(URI(url), it) } }
    }

    @Test fun archiveIdentityVersionAndBothSignersMustMatch() {
        fun valid(name: String = RnApkUpdateRules.PACKAGE_NAME, build: Long = valid.build,
                  ver: String? = version, debug: Boolean = false, running: Long = 1_000_071L,
                  installed: List<String> = cert, incoming: List<String> = cert) =
            RnApkUpdateRules.validArchive(running, valid, name, build, ver, debug, installed, incoming)
        assertTrue(valid())
        assertFalse(valid(name = "vn.edu.uit.becutit.rn"))
        assertFalse(valid(build = 1_000_071L))
        assertFalse(valid(build = 1_000_073L))
        assertFalse(valid(ver = "1.0.73"))
        assertFalse(valid(ver = null))
        assertFalse(valid(debug = true))
        assertFalse(valid(running = valid.build))
        assertFalse(valid(installed = other))
        assertFalse(valid(incoming = other))
        assertFalse(valid(installed = other, incoming = other))
        assertFalse(valid(incoming = listOf(pin, other.single())))
        assertFalse(valid(installed = emptyList()))
    }

    @Test fun copyUsesExactRealBytesAndCountsWithoutOverflow() {
        val out = ByteArrayOutputStream()
        val progress = mutableListOf<Long>()
        RnApkUpdateRules.copyVerified(ByteArrayInputStream(data), out, valid, progress = { progress.add(it) })
        assertArrayEquals(data, out.toByteArray())
        assertEquals(data.size.toLong(), progress.last())
        assertTrue(progress.zipWithNext().all { (a, b) -> b > a })
        RnApkUpdateRules.copyVerified(ByteArrayInputStream(data), null, valid)
    }

    @Test fun rejectsOversizeTruncatedTamperedAndCancellation() {
        val longer = data + byteArrayOf(11)
        val out = ByteArrayOutputStream()
        rejected("verify_failed") { RnApkUpdateRules.copyVerified(ByteArrayInputStream(longer), out, valid) }
        assertTrue(out.size() <= data.size)
        rejected("verify_failed") {
            RnApkUpdateRules.copyVerified(ByteArrayInputStream(data.copyOf(data.size - 1)), null, valid)
        }
        val altered = data.copyOf().apply { this[64] = (this[64].toInt() xor 1).toByte() }
        rejected("verify_failed") { RnApkUpdateRules.copyVerified(ByteArrayInputStream(altered), null, valid) }
        var checks = 0
        rejected("cancelled") {
            RnApkUpdateRules.copyVerified(ByteArrayInputStream(data), null, valid, check = {
                if (++checks == 2) throw RnApkUpdateRules.Failure("cancelled")
            })
        }
        assertEquals(2, checks)
    }

    @Test fun freeSpaceRequiresFullPayloadPlusMargin() {
        val size = data.size.toLong()
        assertTrue(RnApkUpdateRules.hasSpace(size + RnApkUpdateRules.SPACE_MARGIN, size))
        assertFalse(RnApkUpdateRules.hasSpace(size + RnApkUpdateRules.SPACE_MARGIN - 1, size))
        assertTrue(RnApkUpdateRules.hasSpace(200_000_000L + RnApkUpdateRules.SPACE_MARGIN, 200_000_000L))
        assertFalse(RnApkUpdateRules.hasSpace(Long.MAX_VALUE, 200_000_001L))
        assertFalse(RnApkUpdateRules.hasSpace(Long.MAX_VALUE, Long.MAX_VALUE))
        assertFalse(RnApkUpdateRules.hasSpace(Long.MAX_VALUE, 0L))
    }
}
