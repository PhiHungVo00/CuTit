package vn.edu.uit.becutit.rn.audio

import org.junit.Assert.*
import org.junit.Test
import vn.edu.uit.becutit.rn.audio.OfflineVietnameseVoice as Rules

class OfflineVietnameseVoiceTest {
    private val local = Rules.Candidate("vi-offline", "vi", "VN", false, true, 300)
    private val network = local.copy(name = "vi-network", requiresNetwork = true, quality = 500)
    private val missing = local.copy(name = "vi-download", installed = false, quality = 500)
    private val foreign = local.copy(name = "en-local", language = "en", country = "US", quality = 500)

    @Test fun neverChoosesNetworkMissingOrForeignVoice() {
        assertNull(Rules.choose(listOf(network, missing, foreign)))
        assertEquals(local, Rules.choose(listOf(network, missing, foreign, local)))
    }

    @Test fun prefersExactVietnameseLocaleAndThenHighestLocalQuality() {
        val generic = local.copy(name = "vi-generic", country = "", quality = 500)
        val localBetter = local.copy(name = "vi-offline-better", quality = 400)
        assertEquals(localBetter, Rules.choose(listOf(generic, local, localBetter)))
        assertEquals(generic, Rules.choose(listOf(generic)))
    }

    @Test fun failClosedIfEngineRetargetsToAnotherVoiceOrAvailabilityChanges() {
        assertTrue(Rules.selected(local, local))
        assertFalse(Rules.selected(local, null))
        assertFalse(Rules.selected(local, network))
        assertFalse(Rules.selected(local, missing))
        assertFalse(Rules.selected(local, local.copy(requiresNetwork = true)))
        assertFalse(Rules.selected(local, local.copy(installed = false)))
        assertFalse(Rules.selected(local, local.copy(name = "other")))
        assertFalse(Rules.selected(local, local.copy(language = "en")))
    }

    @Test fun missingOrBlankVoiceIdentityIsUnavailable() {
        assertNull(Rules.choose(emptyList()))
        assertNull(Rules.choose(listOf(local.copy(name = ""))))
        assertNull(Rules.choose(listOf(local.copy(name = " "))))
    }
}
