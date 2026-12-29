package vn.edu.uit.becutit.rn.migration

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import vn.edu.uit.becutit.rn.migration.LegacyMigrationPolicy.TargetState

class LegacyMigrationPolicyTest {
    private val a = "12345678-abcd-abcd-abcd-123456789abc"
    private val b = "abcdefgh-1111-1111-1111-111111111111"
    private val other = "12345678-abcd-abcd-abcd-123456789def"

    @Test fun onlyActualReleaseAndExplicitFixtureCanRead() {
        assertTrue(LegacyMigrationPolicy.enabled(false, "vn.edu.uit.becutit", false))
        assertTrue(LegacyMigrationPolicy.enabled(false, "vn.edu.uit.becutit.migrationfixture", true))
        assertFalse(LegacyMigrationPolicy.enabled(false, "vn.edu.uit.becutit.migrationfixture", false))
        assertFalse(LegacyMigrationPolicy.enabled(true, "vn.edu.uit.becutit", true))
        assertFalse(LegacyMigrationPolicy.enabled(false, "vn.edu.uit.becutit.rn", true))
    }

    @Test fun exactAllowlistAndNoRawAuthOrOtherRecords() {
        assertTrue(LegacyMigrationPolicy.fixedKeys.all { LegacyMigrationPolicy.allowedKey(it) })
        assertFalse(LegacyMigrationPolicy.allowedKey("cutit:phien-do:v1:bai:u0al7"))
        assertFalse(LegacyMigrationPolicy.allowedKey("cutit:phien-do:v1:kiem-tra:u1"))
        for (key in listOf("becutit.auth", "becutit.learner.extra", "becutit.social.outbox", "becutit.feedback.draft", "cookies", "cutit:phien-do:v1:bai:../a", "cutit:phien-do:v1:other:u1", "cutit:phien-do:v1:bai:")) {
            assertFalse(LegacyMigrationPolicy.allowedKey(key))
        }
    }

    @Test fun allUnownedDraftNamespaceKeysAreCountOnlyNotRawAllowlisted() {
        for (key in listOf("cutit:phien-do:v1:bai:u0al7", "cutit:phien-do:v1:kiem-tra:u1",
            "cutit:phien-do:v1:bai:../a", "cutit:phien-do:v1:other:u1", "cutit:phien-do:v1:")) {
            assertTrue(LegacyMigrationPolicy.retainedDraftKey(key))
            assertFalse(LegacyMigrationPolicy.allowedKey(key))
        }
        assertFalse(LegacyMigrationPolicy.retainedDraftKey("becutit.feedback.draft"))
        assertFalse(LegacyMigrationPolicy.retainedDraftKey("cutit:phien-do:v2:bai:u1"))
        assertTrue(LegacyMigrationPolicy.validRetainedDraftCount(0))
        assertTrue(LegacyMigrationPolicy.validRetainedDraftCount(2))
        assertTrue(LegacyMigrationPolicy.validRetainedDraftCount(Int.MAX_VALUE.toLong()))
        assertFalse(LegacyMigrationPolicy.validRetainedDraftCount(-1))
        assertFalse(LegacyMigrationPolicy.validRetainedDraftCount(Int.MAX_VALUE.toLong() + 1))
        // Auth-only can continue with a separate count; passing a raw draft key still fails.
        assertTrue(LegacyMigrationPolicy.pristineAuthOnly(listOf("becutit.device"), true, false, false))
        assertFalse(LegacyMigrationPolicy.pristineAuthOnly(listOf("cutit:phien-do:v1:bai:u1"), true, false, false))
    }

    @Test fun onlyConfirmedMatchingOwnerWithoutTransitions() {
        assertTrue(LegacyMigrationPolicy.ownsSnapshot(a, a, false, null, false))
        assertFalse(LegacyMigrationPolicy.ownsSnapshot(a, null, false, null, false))
        assertFalse(LegacyMigrationPolicy.ownsSnapshot(b, b, false, null, false))
        assertFalse(LegacyMigrationPolicy.ownsSnapshot(a, other, false, null, false))
        assertFalse(LegacyMigrationPolicy.ownsSnapshot(a, a, true, null, false))
        assertFalse(LegacyMigrationPolicy.ownsSnapshot(a, a, false, a, false))
        assertFalse(LegacyMigrationPolicy.ownsSnapshot(a, a, false, null, true))
    }

    @Test fun authOnlyRequiresStrictAbsenceOfEveryOwnerSensitiveSource() {
        assertTrue(LegacyMigrationPolicy.pristineAuthOnly(emptyList(), true, false, false))
        assertTrue(LegacyMigrationPolicy.pristineAuthOnly(listOf("becutit.device", "becutit.theme", "becutit.welcome", "becutit.learner-tour"), true, false, false))
        for (key in listOf("becutit.learner", "becutit.progress", "becutit.sync", "becutit.toneGym", "becutit.feedback.draft", "cutit:phien-do:v1:bai:u1l1", "cutit:phien-do:v1:kiem-tra:u1")) {
            assertFalse(LegacyMigrationPolicy.pristineAuthOnly(listOf(key), true, false, false))
        }
        assertFalse(LegacyMigrationPolicy.pristineAuthOnly(emptyList(), false, false, false))
        assertFalse(LegacyMigrationPolicy.pristineAuthOnly(emptyList(), true, true, false))
        assertFalse(LegacyMigrationPolicy.pristineAuthOnly(emptyList(), true, false, true))
    }

    @Test fun ownerlessDeviceOnlyCanOpenWithoutAssigningPrivateData() {
        assertEquals(setOf("becutit.device", "becutit.theme", "becutit.welcome", "becutit.learner-tour"), LegacyMigrationPolicy.deviceOnlyKeys)
        assertFalse(LegacyMigrationPolicy.ownerlessHasPrivate(false, false, false, false, 0))
        assertTrue(LegacyMigrationPolicy.ownerlessHasPrivate(true, false, false, false, 0))
        assertTrue(LegacyMigrationPolicy.ownerlessHasPrivate(false, true, false, false, 0))
        assertTrue(LegacyMigrationPolicy.ownerlessHasPrivate(false, false, true, false, 0))
        assertTrue(LegacyMigrationPolicy.ownerlessHasPrivate(false, false, false, true, 0))
        assertTrue(LegacyMigrationPolicy.ownerlessHasPrivate(false, false, false, false, 1))
        assertTrue(LegacyMigrationPolicy.ownerlessHasPrivate(false, false, false, false, Int.MAX_VALUE))
    }

    @Test(expected = IllegalArgumentException::class)
    fun negativeOwnerlessDraftCountIsMalformedNotAnApproval() {
        LegacyMigrationPolicy.ownerlessHasPrivate(false, false, false, false, -1)
    }

    @Test fun receiptSurvivesLogoutAndDoesNotReplaceExistingCredentials() {
        assertEquals(TargetState.EMPTY, LegacyMigrationPolicy.targetState(false, false, null, a, false))
        assertEquals(TargetState.INSTALLED, LegacyMigrationPolicy.targetState(true, false, a, a, true))
        assertEquals(TargetState.CONFLICT, LegacyMigrationPolicy.targetState(false, false, a, a, false))
        assertEquals(TargetState.CONFLICT, LegacyMigrationPolicy.targetState(false, true, null, a, false))
        assertEquals(TargetState.CONFLICT, LegacyMigrationPolicy.targetState(true, false, null, a, true))
        assertEquals(TargetState.CONFLICT, LegacyMigrationPolicy.targetState(true, false, other, a, true))
        assertEquals(TargetState.CONFLICT, LegacyMigrationPolicy.targetState(true, false, a, a, false))
    }

    @Test fun onlyTheReadersOwnMainFrameDocumentPassesTheRequestBlock() {
        assertTrue(LegacyMigrationPolicy.ownDocument(true, "data"))
        for (scheme in listOf("https", "http", "file", "content", "blob", null)) assertFalse(LegacyMigrationPolicy.ownDocument(true, scheme))
        assertFalse(LegacyMigrationPolicy.ownDocument(false, "data"))
    }
}
