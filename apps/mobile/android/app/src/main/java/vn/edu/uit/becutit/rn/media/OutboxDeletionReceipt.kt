package vn.edu.uit.becutit.rn.media

/** Native local managed-files scope. PREPARED is not deletion authorization. */
internal object OutboxDeletionReceipt {
    const val SCOPE = "managed-social-outbox-v1"
    const val MAX_RECEIPTS = 256
    enum class Phase { PREPARED, CONFIRMED, COMPLETED }
    data class Binding(val ownerDigest: String, val operationDigest: String) {
        init { require(OutboxMediaPolicy.validHex(ownerDigest) && OutboxMediaPolicy.validHex(operationDigest)) }
        val key get() = "receipt:$operationDigest"
    }
    data class Receipt(val binding: Binding, val phase: Phase) {
        fun encode() = "$SCOPE|${binding.ownerDigest}|${binding.operationDigest}|${phase.name}"
    }

    fun bind(ownerId: String, operationId: String): Binding {
        require(OutboxMediaPolicy.validUuid(ownerId) && OutboxMediaPolicy.validUuid(operationId))
        return Binding(OutboxMediaPolicy.digest(ownerId), OutboxMediaPolicy.digest(operationId))
    }
    fun decode(raw: String): Receipt {
        require(raw.length <= 256)
        val fields = raw.split('|')
        require(fields.size == 4 && fields[0] == SCOPE)
        return Receipt(Binding(fields[1], fields[2]), Phase.valueOf(fields[3]))
    }
    private fun exact(binding: Binding, receipt: Receipt?): Receipt = checkNotNull(receipt).also { check(it.binding == binding) }

    /** Caller must hold actual current secure owner proof; no data removal in either transition. */
    fun prepare(binding: Binding, previous: Receipt?): Receipt = previous?.let { exact(binding, it) } ?: Receipt(binding, Phase.PREPARED)
    /** Caller additionally is the trusted JS lifecycle after confirmed bound-owner server deletion. */
    fun confirm(binding: Binding, previous: Receipt?): Receipt {
        val receipt = exact(binding, previous)
        return if (receipt.phase == Phase.PREPARED) receipt.copy(phase=Phase.CONFIRMED) else receipt
    }
    /** Exact durable ACK receipt only; no current auth needed after confirmed revocation. */
    fun finish(binding: Binding, previous: Receipt?, clearExactOwner: () -> Unit): Receipt {
        val receipt = exact(binding, previous)
        check(receipt.phase != Phase.PREPARED)
        if (receipt.phase == Phase.COMPLETED) return receipt // tombstone: never replay against newer data
        clearExactOwner()
        return receipt.copy(phase=Phase.COMPLETED)
    }
}
