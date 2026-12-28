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
        assertTrue(LegacyMigrationPolicy.allowedKey("cutit:phien-do:v1:bai:u0al7"))
        assertTrue(LegacyMigrationPolicy.allowedKey("cutit:phien-do:v1:kiem-tra:u1"))
        for (key in listOf("becutit.auth", "becutit.learner.extra", "becutit.social.outbox", "becutit.feedback.draft", "cookies", "cutit:phien-do:v1:bai:../a", "cutit:phien-do:v1:other:u1", "cutit:phien-do:v1:bai:")) {
            assertFalse(LegacyMigrationPolicy.allowedKey(key))
        }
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

    @Test fun receiptSurvivesLogoutAndDoesNotReplaceExistingCredentials() {
        assertEquals(TargetState.EMPTY, LegacyMigrationPolicy.targetState(false, false, null, a, false))
        assertEquals(TargetState.INSTALLED, LegacyMigrationPolicy.targetState(true, false, a, a, true))
        assertEquals(TargetState.CONFLICT, LegacyMigrationPolicy.targetState(false, false, a, a, false))
        assertEquals(TargetState.CONFLICT, LegacyMigrationPolicy.targetState(false, true, null, a, false))
        assertEquals(TargetState.CONFLICT, LegacyMigrationPolicy.targetState(true, false, null, a, true))
        assertEquals(TargetState.CONFLICT, LegacyMigrationPolicy.targetState(true, false, other, a, true))
        assertEquals(TargetState.CONFLICT, LegacyMigrationPolicy.targetState(true, false, a, a, false))
    }
}
