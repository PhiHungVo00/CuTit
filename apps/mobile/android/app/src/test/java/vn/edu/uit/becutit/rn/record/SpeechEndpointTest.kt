package vn.edu.uit.becutit.rn.record

import kotlin.math.PI
import kotlin.math.sin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SpeechEndpointTest {
    // Deterministic synthetic PCM, no microphone or real learner audio.
    private fun frame(amplitude: Int, frequency: Int = 180): ShortArray =
        ShortArray(320) { i -> (amplitude * sin(2.0 * PI * frequency * i / 16_000.0)).toInt().toShort() }

    private fun feed(endpoint: SpeechEndpoint, count: Int, amplitude: Int): SpeechEnd? {
        var result: SpeechEnd? = null
        repeat(count) {
            result = endpoint.feed(frame(amplitude), 320)
            if (result != null) return result
        }
        return result
    }

    @Test
    fun modulatedUtteranceStopsOnlyAfterTrailingSilence() {
        val endpoint = SpeechEndpoint()
        assertNull(feed(endpoint, 15, 100))
        // Alternating real sample energy models an utterance envelope, not recognized words.
        repeat(30) { n -> assertNull(endpoint.feed(frame(if (n % 5 < 2) 2500 else 9000), 320)) }
        assertNull(feed(endpoint, 39, 80))
        assertEquals(SpeechEnd.SPEECH_END, endpoint.feed(frame(80), 320))
        assertEquals(SpeechEnd.SPEECH_END, endpoint.feed(frame(9000), 320))
    }

    @Test
    fun shortInternalPauseDoesNotEndSentence() {
        val endpoint = SpeechEndpoint()
        assertNull(feed(endpoint, 10, 80))
        repeat(20) { n -> assertNull(endpoint.feed(frame(if (n % 2 == 0) 2200 else 10000), 320)) }
        assertNull(feed(endpoint, 28, 80))
        repeat(16) { n -> assertNull(endpoint.feed(frame(if (n % 2 == 0) 2300 else 8500), 320)) }
        assertNull(feed(endpoint, 39, 80))
        assertEquals(SpeechEnd.SPEECH_END, endpoint.feed(frame(80), 320))
    }

    @Test
    fun quietOrConstantLoudHumDoesNotAuthorizeAutomaticSubmission() {
        for (amplitude in listOf(0, 120, 7000)) {
            val endpoint = SpeechEndpoint()
            assertNull(feed(endpoint, 199, amplitude))
            assertEquals(SpeechEnd.NO_SPEECH, endpoint.feed(frame(amplitude), 320))
        }
    }

    @Test
    fun briefNoiseImpulseIsNotSustainedSpeech() {
        val endpoint = SpeechEndpoint()
        assertNull(feed(endpoint, 15, 100))
        repeat(5) { n -> assertNull(endpoint.feed(frame(if (n % 2 == 0) 2500 else 13000), 320)) }
        assertNull(feed(endpoint, 179, 100))
        assertEquals(SpeechEnd.NO_SPEECH, endpoint.feed(frame(100), 320))
    }

    @Test
    fun continuousVoiceLikeActivityEndsAtEightSecondsNotLater() {
        val endpoint = SpeechEndpoint()
        assertNull(feed(endpoint, 10, 80))
        for (n in 0 until 389) assertNull(endpoint.feed(frame(if (n % 2 == 0) 3000 else 13000), 320))
        assertEquals(SpeechEnd.LIMIT, endpoint.feed(frame(9000), 320))
        assertEquals(SpeechEnd.LIMIT, endpoint.atLimit())
    }

    @Test
    fun partiallyReadNativeChunkDoesNotInventFrameTiming() {
        val endpoint = SpeechEndpoint()
        repeat(398) { assertNull(endpoint.feed(frame(80), 160)) }
        assertNull(endpoint.feed(frame(80), 160))
        assertEquals(SpeechEnd.NO_SPEECH, endpoint.feed(frame(80), 160))
    }

    @Test
    fun wallLimitWithoutVoiceAndTerminalReasonAreFailClosed() {
        val endpoint = SpeechEndpoint()
        assertNull(feed(endpoint, 50, 100))
        assertEquals(SpeechEnd.NO_SPEECH, endpoint.atLimit())
        assertTrue(endpoint.feed(frame(13000), 320) == SpeechEnd.NO_SPEECH)
    }
}
