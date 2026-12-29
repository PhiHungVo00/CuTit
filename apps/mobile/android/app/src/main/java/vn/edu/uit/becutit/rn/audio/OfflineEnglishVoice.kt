package vn.edu.uit.becutit.rn.audio

/** An English answer cue must be explicit en-US, installed, and network-free. */
internal object OfflineEnglishVoice {
    fun eligible(voice: OfflineVietnameseVoice.Candidate): Boolean =
        voice.name.isNotBlank() && voice.language.equals("en", ignoreCase = true) &&
            voice.country.equals("US", ignoreCase = true) && !voice.requiresNetwork && voice.installed

    fun choose(voices: Collection<OfflineVietnameseVoice.Candidate>): OfflineVietnameseVoice.Candidate? =
        voices.asSequence().filter(::eligible)
            .sortedWith(compareByDescending<OfflineVietnameseVoice.Candidate> { it.quality }.thenBy { it.name })
            .firstOrNull()

    fun selected(expected: OfflineVietnameseVoice.Candidate, actual: OfflineVietnameseVoice.Candidate?): Boolean =
        actual != null && eligible(expected) && expected.name == actual.name && eligible(actual)
}
