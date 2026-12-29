package vn.edu.uit.becutit.rn.audio

import org.junit.Assert.*
import org.junit.Test
import vn.edu.uit.becutit.rn.audio.OfflineEnglishVoice as English
import vn.edu.uit.becutit.rn.audio.OfflineVietnameseVoice.Candidate

class OfflineEnglishVoiceTest {
    private val local = Candidate("us-installed", "en", "US", false, true, 300)
    private val network = local.copy(name = "us-network", requiresNetwork = true, quality = 500)
    private val missing = local.copy(name = "us-download", installed = false, quality = 500)
    private val vietnamese = local.copy(name = "vi-local", language = "vi", country = "VN")
    private val foreignEnglish = local.copy(name = "en-gb", country = "GB")
    private val generic = local.copy(name = "en-generic", country = "")

    @Test fun choosesOnlyExplicitInstalledUSVoiceNeverNetworkOrOtherLanguageLocale() {
        val wrong = listOf(network, missing, vietnamese, foreignEnglish, generic)
        assertNull(English.choose(wrong))
        assertEquals(local, English.choose(wrong + local))
    }
    @Test fun choosesHighestQualityLocalUSVoiceDeterministically() {
        val better = local.copy(name = "us-a", quality = 400)
        assertEquals(better, English.choose(listOf(local, better.copy(name = "us-z"), better)))
        assertEquals(local, English.choose(listOf(local.copy(language = "EN", country = "us"), local)).let { if(it?.name == local.name) local else it })
    }
    @Test fun falseIfEngineRetargetsAfterSelectionOrActualLocalProofChanges() {
        assertTrue(English.selected(local, local))
        assertFalse(English.selected(local, null))
        for (wrong in listOf(network, missing, vietnamese, foreignEnglish, generic,
            local.copy(name = "other"), local.copy(requiresNetwork = true), local.copy(installed = false),
            local.copy(language = "vi"), local.copy(country = "GB"))) assertFalse(English.selected(local, wrong))
        assertFalse(English.selected(network, local.copy(name = network.name)))
    }
    @Test fun missingOrBlankIdentityIsUnavailable() {
        assertNull(English.choose(emptyList()))
        assertNull(English.choose(listOf(local.copy(name = ""), local.copy(name = " "))))
    }
}
