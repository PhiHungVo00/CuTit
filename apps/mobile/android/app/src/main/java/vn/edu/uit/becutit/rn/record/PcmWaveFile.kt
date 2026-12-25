package vn.edu.uit.becutit.rn.record

import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import kotlin.math.sqrt

internal object PcmWaveFile {
    private const val HEADER_BYTES = 44
    private const val CHANNELS = 1
    private const val BITS_PER_SAMPLE = 16
    private const val PCM_FORMAT = 1

    data class Info(
        val sampleRate: Int,
        val channels: Int,
        val bitsPerSample: Int,
        val durationMs: Double,
        val bytes: Int,
        val rms: Double,
        val peak: Double,
    )

    fun writeHeader(file: RandomAccessFile, sampleRate: Int, bytes: Int) {
        val frameBytes = CHANNELS * Short.SIZE_BYTES
        val header = ByteBuffer.allocate(HEADER_BYTES).order(ByteOrder.LITTLE_ENDIAN)
        header.put("RIFF".toByteArray(Charsets.US_ASCII))
        header.putInt(HEADER_BYTES - 8 + bytes)
        header.put("WAVEfmt ".toByteArray(Charsets.US_ASCII))
        header.putInt(16)
        header.putShort(PCM_FORMAT.toShort())
        header.putShort(CHANNELS.toShort())
        header.putInt(sampleRate)
        header.putInt(sampleRate * frameBytes)
        header.putShort(frameBytes.toShort())
        header.putShort(BITS_PER_SAMPLE.toShort())
        header.put("data".toByteArray(Charsets.US_ASCII))
        header.putInt(bytes)
        file.seek(0)
        file.write(header.array())
    }

    // Reads the fixed PCM header produced by writeHeader and measures its actual payload.
    fun read(file: File): Info = RandomAccessFile(file, "r").use { input ->
        val headerBytes = ByteArray(HEADER_BYTES)
        input.readFully(headerBytes)
        val header = ByteBuffer.wrap(headerBytes).order(ByteOrder.LITTLE_ENDIAN)
        check(String(headerBytes, 0, 4, Charsets.US_ASCII) == "RIFF" &&
            String(headerBytes, 8, 8, Charsets.US_ASCII) == "WAVEfmt " &&
            String(headerBytes, 36, 4, Charsets.US_ASCII) == "data" &&
            header.getInt(16) == 16 && header.getShort(20).toInt() == PCM_FORMAT
        ) { "Invalid PCM WAV header" }

        val channels = header.getShort(22).toInt()
        val sampleRate = header.getInt(24)
        val frameBytes = header.getShort(32).toInt()
        val bitsPerSample = header.getShort(34).toInt()
        val bytes = header.getInt(40)
        check(sampleRate > 0 && channels == CHANNELS && bitsPerSample == BITS_PER_SAMPLE &&
            frameBytes == channels * Short.SIZE_BYTES &&
            header.getInt(28) == sampleRate * frameBytes &&
            header.getInt(4).toLong() + 8 == input.length() &&
            bytes > 0 && bytes % frameBytes == 0 && HEADER_BYTES.toLong() + bytes == input.length()
        ) { "Invalid PCM WAV payload" }

        val buffer = ByteArray(8_192)
        val pcm = ByteBuffer.wrap(buffer).order(ByteOrder.LITTLE_ENDIAN)
        var remaining = bytes
        var squares = 0.0
        var peak = 0
        while (remaining > 0) {
            val count = minOf(remaining, buffer.size)
            input.readFully(buffer, 0, count)
            pcm.position(0)
            repeat(count / Short.SIZE_BYTES) {
                val sample = pcm.short.toInt()
                squares += sample.toDouble() * sample
                peak = maxOf(peak, abs(sample))
            }
            remaining -= count
        }

        Info(
            sampleRate = sampleRate,
            channels = channels,
            bitsPerSample = bitsPerSample,
            durationMs = (bytes / frameBytes) * 1000.0 / sampleRate,
            bytes = bytes,
            rms = sqrt(squares / (bytes / Short.SIZE_BYTES)) / 32_768.0,
            peak = peak / 32_768.0,
        )
    }
}
