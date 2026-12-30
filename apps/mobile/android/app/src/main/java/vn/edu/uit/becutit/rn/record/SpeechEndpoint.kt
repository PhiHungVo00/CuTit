package vn.edu.uit.becutit.rn.record

import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/** Local acoustic endpoint only. Never recognizes words or decides correctness.
 * Fixed 20 ms PCM frames, adaptive quiet floor, sustained modulated activity,
 * an 800 ms trailing quiet window, and bounded waiting/capture.
 */
internal enum class SpeechEnd(val wire: String) {
    MANUAL("manual"), SPEECH_END("speech-end"), NO_SPEECH("no-speech"), LIMIT("limit")
}

internal class SpeechEndpoint {
    private var frameSquares = 0.0
    private var frameCount = 0
    private var elapsed = 0
    private var floorDb = -45.0
    private var calibrationMin = 0.0
    private var activityMs = 0
    private var gapMs = 0
    private var lowDb = 0.0
    private var highDb = -90.0
    private var quietMs = 0
    private var heard = false
    private var ended: SpeechEnd? = null

    fun feed(samples: ShortArray, count: Int): SpeechEnd? {
        require(count in 0..samples.size)
        ended?.let { return it }
        for (i in 0 until count) {
            val value = samples[i].toDouble() / 32768.0
            frameSquares += value * value
            frameCount++
            if (frameCount == FRAME_SAMPLES) {
                val rms = sqrt(frameSquares / FRAME_SAMPLES)
                frameSquares = 0.0
                frameCount = 0
                val db = if (rms > 0.0) 20.0 * log10(rms) else -90.0
                update(db)?.let { return it }
            }
        }
        return null
    }

    private fun update(rawDb: Double): SpeechEnd? {
        elapsed += FRAME_MS
        val db = rawDb.coerceIn(-90.0, 0.0)
        if (elapsed <= CALIBRATION_MS) {
            calibrationMin = min(calibrationMin, db)
            floorDb = min(-45.0, calibrationMin).coerceAtLeast(-80.0)
            return null
        }

        if (heard) {
            // Hysteresis prevents tiny gaps between syllables from stopping.
            val threshold = max(-54.0, floorDb + 5.0)
            quietMs = if (db >= threshold) 0 else quietMs + FRAME_MS
            if (quietMs >= TAIL_MS) return finish(SpeechEnd.SPEECH_END)
        } else {
            val threshold = max(-48.0, floorDb + 10.0)
            if (db >= threshold) {
                activityMs += FRAME_MS
                gapMs = 0
                lowDb = min(lowDb, db)
                highDb = max(highDb, db)
                // Steady loud hum is not automatically treated as a voice.
                if (activityMs >= MIN_ACTIVITY_MS && highDb - lowDb >= MIN_RANGE_DB) {
                    heard = true
                    quietMs = 0
                }
            } else {
                gapMs += FRAME_MS
                if (gapMs >= RESET_GAP_MS) {
                    activityMs = 0
                    lowDb = 0.0
                    highDb = -90.0
                    floorDb = (floorDb * 0.9 + db * 0.1).coerceIn(-80.0, -30.0)
                }
            }
        }

        if (elapsed >= MAX_MS) return atLimit()
        // Leave a short chance for an utterance starting just before idle expiry.
        if (!heard && elapsed >= WAIT_MS &&
            (activityMs == 0 || activityMs >= MIN_ACTIVITY_MS || elapsed >= WAIT_MS + MIN_ACTIVITY_MS)
        ) return finish(SpeechEnd.NO_SPEECH)
        return null
    }

    fun atLimit(): SpeechEnd = ended ?: finish(if (heard) SpeechEnd.LIMIT else SpeechEnd.NO_SPEECH)

    private fun finish(reason: SpeechEnd): SpeechEnd {
        ended = reason
        return reason
    }

    private companion object {
        const val FRAME_MS = 20
        const val FRAME_SAMPLES = 320 // fixed native recorder PCM16, 16 kHz, mono
        const val CALIBRATION_MS = 160
        const val MIN_ACTIVITY_MS = 240
        const val MIN_RANGE_DB = 6.0
        const val RESET_GAP_MS = 200
        const val TAIL_MS = 800
        const val WAIT_MS = 4000
        const val MAX_MS = 8000
    }
}
