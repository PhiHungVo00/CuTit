package vn.edu.uit.becutit.rn.media

import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayInputStream
import vn.edu.uit.becutit.rn.media.OutboxDeletionReceipt.Phase
import vn.edu.uit.becutit.rn.media.OutboxMediaPolicy.Key

class OutboxDeletionReceiptTest {
    @get:Rule val temp = TemporaryFolder()
    private val owner = "11111111-1111-4111-8111-111111111111"
    private val other = "22222222-2222-4222-8222-222222222222"
    private val op = "33333333-3333-4333-8333-333333333333"
    private val otherOp = "44444444-4444-4444-8444-444444444444"
    private val cid = "55555555-5555-4555-8555-555555555555"
    private val msg = "66666666-6666-4666-8666-666666666666"
    private val key = Key(owner,cid,msg)
    private val foreignKey = Key(other,cid,msg)
    private val binding = OutboxDeletionReceipt.bind(owner,op)
    private val png = byteArrayOf(0x89.toByte(),0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1)
    private fun blocked(call: () -> Unit) { try { call(); fail("Expected receipt check") } catch (_: IllegalArgumentException) {} catch (_: IllegalStateException) {} }
    private fun stage(store:OutboxMediaStore,key:Key) = store.stage(key,"image/png",png.size.toLong(),"synthetic.png") { ByteArrayInputStream(png) }

    @Test fun preparedNeverAuthorizesAnyDeletion() {
        val store=OutboxMediaStore(temp.newFolder("prepared"));val ref=stage(store,key)
        val prepared=OutboxDeletionReceipt.prepare(binding,null)
        assertEquals(Phase.PREPARED,prepared.phase)
        assertEquals(prepared,OutboxDeletionReceipt.decode(prepared.encode()))
        assertEquals(prepared,OutboxDeletionReceipt.prepare(binding,prepared))
        blocked { OutboxDeletionReceipt.finish(binding,prepared){store.clearOwner(owner)} }
        blocked { OutboxDeletionReceipt.finish(binding,null){store.clearOwner(owner)} }
        assertArrayEquals(png,store.resolve(key,ref.ref,ref.sha256,ref.size,ref.type).file.readBytes())
    }

    @Test fun confirmedExactReceiptCanClearOnlyItsOwnerAfterCredentialRevoked() {
        val store=OutboxMediaStore(temp.newFolder("confirmed"));val ref=stage(store,key);val foreign=stage(store,foreignKey)
        val prepared=OutboxDeletionReceipt.prepare(binding,null)
        val confirmed=OutboxDeletionReceipt.confirm(binding,prepared)
        assertEquals(Phase.CONFIRMED,confirmed.phase)
        assertEquals(confirmed,OutboxDeletionReceipt.confirm(binding,confirmed))
        blocked { OutboxDeletionReceipt.finish(OutboxDeletionReceipt.bind(other,op),confirmed){store.clearOwner(other)} }
        blocked { OutboxDeletionReceipt.finish(OutboxDeletionReceipt.bind(owner,otherOp),confirmed){store.clearOwner(owner)} }
        assertArrayEquals(png,store.resolve(key,ref.ref,ref.sha256,ref.size,ref.type).file.readBytes())
        val complete=OutboxDeletionReceipt.finish(binding,confirmed){store.clearOwner(owner)}
        assertEquals(Phase.COMPLETED,complete.phase)
        blocked { store.resolve(key,ref.ref,ref.sha256,ref.size,ref.type) }
        assertArrayEquals(png,store.resolve(foreignKey,foreign.ref,foreign.sha256,foreign.size,foreign.type).file.readBytes())
        val future=stage(store,key)
        assertEquals(complete,OutboxDeletionReceipt.finish(binding,complete){fail("Completed receipt replay")})
        assertArrayEquals(png,store.resolve(key,future.ref,future.sha256,future.size,future.type).file.readBytes())
    }

    @Test fun failedCleanupKeepsConfirmedReceiptForExactRetry() {
        val store=OutboxMediaStore(temp.newFolder("retry"));val ref=stage(store,key)
        val bindingReceipt=OutboxDeletionReceipt.confirm(binding,OutboxDeletionReceipt.prepare(binding,null))
        blocked { OutboxDeletionReceipt.finish(binding,bindingReceipt){error("synthetic interrupted removal") } }
        assertEquals(Phase.CONFIRMED,bindingReceipt.phase)
        assertArrayEquals(png,store.resolve(key,ref.ref,ref.sha256,ref.size,ref.type).file.readBytes())
        // If a crash takes place after exact files are gone but before the completion checkpoint,
        // clearing the same now-empty directory is safe and the completion tombstone is durable.
        store.clearOwner(owner)
        assertEquals(Phase.COMPLETED,OutboxDeletionReceipt.finish(binding,bindingReceipt){store.clearOwner(owner)}.phase)
    }

    @Test fun wrongScopeMalformedReceiptOrMissingPreparedCannotConfirmOrFinish() {
        val prepared=OutboxDeletionReceipt.prepare(binding,null)
        blocked { OutboxDeletionReceipt.confirm(binding,null) }
        blocked { OutboxDeletionReceipt.prepare(OutboxDeletionReceipt.bind(other,op),prepared) }
        blocked { OutboxDeletionReceipt.confirm(OutboxDeletionReceipt.bind(owner,otherOp),prepared) }
        blocked { OutboxDeletionReceipt.decode(prepared.encode().replace(OutboxDeletionReceipt.SCOPE,"all-legacy-data")) }
        blocked { OutboxDeletionReceipt.bind(owner,"../operation") }
    }
}
