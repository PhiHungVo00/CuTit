package vn.edu.uit.becutit.rn.audio

/** A dedicated offline speech request may select only a positively local, installed Vietnamese voice. */
internal object OfflineVietnameseVoice {
    data class Candidate(
        val name: String,
        val language: String,
        val country: String,
        val requiresNetwork: Boolean,
        val installed: Boolean,
        val quality: Int,
    )

    fun eligible(voice: Candidate): Boolean = voice.name.isNotBlank() &&
        voice.language.equals("vi", ignoreCase = true) && !voice.requiresNetwork && voice.installed

    fun choose(voices: Collection<Candidate>): Candidate? = voices.asSequence()
        .filter(::eligible)
        .sortedWith(compareByDescending<Candidate> { it.country.equals("VN", ignoreCase = true) }
            .thenByDescending { it.quality }.thenBy { it.name })
        .firstOrNull()

    fun selected(expected: Candidate, actual: Candidate?): Boolean =
        actual != null && expected.name == actual.name && eligible(actual)
}
