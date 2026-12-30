package vn.edu.uit.becutit.rn.media

import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayInputStream
import java.io.File
import java.security.MessageDigest
import vn.edu.uit.becutit.rn.media.OutboxMediaPolicy.Key

class OutboxMediaPolicyTest {
    @get:Rule val temp = TemporaryFolder()
    private val owner = "11111111-1111-4111-8111-111111111111"
    private val other = "22222222-2222-4222-8222-222222222222"
    private val cid = "33333333-3333-4333-8333-333333333333"
    private val msg = "44444444-4444-4444-8444-444444444444"
    private val otherMsg = "55555555-5555-4555-8555-555555555555"
    private val key = Key(owner, cid, msg)
    // Synthetic byte fixtures for the exact server-approved sniff signatures; no real media.
    private val png = byteArrayOf(0x89.toByte(),0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1,2,3)
    private val changed = png.copyOf().also { it[it.lastIndex] = 4 }
    private fun sha(bytes: ByteArray) = OutboxMediaPolicy.hexDigest(MessageDigest.getInstance("SHA-256").digest(bytes))
    private fun failClosed(block: () -> Unit) { try { block(); fail("Expected fail-closed managed media check") } catch (_: IllegalArgumentException) { } catch (_: IllegalStateException) { } }
    private fun stage(store: OutboxMediaStore, k: Key = key, bytes: ByteArray = png) = store.stage(k,"image/png",bytes.size.toLong(),"synthetic.png") { ByteArrayInputStream(bytes) }

    @Test fun exactGatewaySignaturesAndPickerNames() {
        assertEquals("image/png", OutboxMediaPolicy.sniff(png))
        assertEquals("image/jpeg", OutboxMediaPolicy.sniff(byteArrayOf(0xff.toByte(),0xd8.toByte(),0xff.toByte())))
        assertEquals("image/webp", OutboxMediaPolicy.sniff("RIFF0000WEBP".toByteArray()))
        assertEquals("audio/ogg", OutboxMediaPolicy.sniff("OggS".toByteArray()))
        assertEquals("audio/mp4", OutboxMediaPolicy.sniff("0000ftypM4A ".toByteArray()))
        assertEquals("audio/mp4", OutboxMediaPolicy.sniff("0000ftypisom".toByteArray()))
        assertNull(OutboxMediaPolicy.sniff("0000ftypheic".toByteArray()))
        assertNull(OutboxMediaPolicy.sniff("0000ftypqt  ".toByteArray()))
        assertEquals("audio/webm", OutboxMediaPolicy.sniff(byteArrayOf(0x1a,0x45,0xdf.toByte(),0xa3.toByte())+"webm".toByteArray()))
        assertNull(OutboxMediaPolicy.sniff(byteArrayOf(0x1a,0x45,0xdf.toByte(),0xa3.toByte())+"matroska".toByteArray()))
        assertTrue(OutboxMediaPolicy.pickedNameAllowed("cutit-upload-$msg.jpg","image/jpeg"))
        assertTrue(OutboxMediaPolicy.pickedNameAllowed("cutit-voice-$msg.m4a","audio/mp4"))
        assertFalse(OutboxMediaPolicy.pickedNameAllowed("cutit-upload-$msg.jpg","audio/mp4"))
        assertFalse(OutboxMediaPolicy.pickedNameAllowed("../cutit-upload-$msg.jpg","image/jpeg"))
        assertEquals("voice.m4a", OutboxMediaPolicy.safeName("../private.m4a","audio/mp4"))
        assertEquals("ghi__m_1.m4a", OutboxMediaPolicy.safeName("ghi âm 1.m4a","audio/mp4"))
        assertFalse(OutboxMediaPolicy.validSize("image/png",OutboxMediaPolicy.IMAGE_MAX+1))
        assertFalse(OutboxMediaPolicy.validSize("audio/mp4",OutboxMediaPolicy.VOICE_MAX+1))
        failClosed { Key("../../escape",cid,msg) }
    }

    @Test fun actualFilesystemStagingAndRestartResolution() {
        val base = temp.newFolder("private")
        val source = temp.newFile("picker-synthetic.png").apply { writeBytes(png) }
        val store = OutboxMediaStore(base)
        val staged = store.stage(key,"image/png",source.length(),"synthetic.png") { source.inputStream() }
        assertEquals(sha(png),staged.sha256)
        assertArrayEquals(png,source.readBytes()) // source never moved/deleted
        val restarted = OutboxMediaStore(base)
        val result = restarted.resolve(key,staged.ref,staged.sha256,staged.size,staged.type)
        assertArrayEquals(png,result.file.readBytes())
        assertEquals(staged,stage(restarted))
        failClosed { restarted.resolve(Key(other,cid,msg),staged.ref,staged.sha256,staged.size,staged.type) }
        failClosed { restarted.resolve(Key(owner,cid,otherMsg),staged.ref,staged.sha256,staged.size,staged.type) }
        failClosed { restarted.resolve(key,staged.ref,sha(changed),staged.size,staged.type) }
        failClosed { stage(restarted,bytes=changed) }
        assertArrayEquals(png,result.file.readBytes())
    }

    @Test fun crashAfterPayloadBeforeMetadataIsRecoverableOnlyWithExactBytes() {
        val store = OutboxMediaStore(temp.newFolder("crash"))
        val staged = stage(store)
        val file = store.resolve(key,staged.ref,staged.sha256,staged.size,staged.type).file
        assertTrue(File(file.parentFile,"meta.properties").delete()) // synthetic interrupted commit only
        failClosed { stage(store,bytes=changed) }
        assertArrayEquals(png,file.readBytes())
        assertEquals(staged,stage(store))
        file.writeBytes(changed)
        failClosed { store.resolve(key,staged.ref,staged.sha256,staged.size,staged.type) }
    }

    @Test fun exactRefAndOwnerRemovalCannotTouchOtherRows() {
        val store = OutboxMediaStore(temp.newFolder("remove"))
        val a = stage(store); val siblingKey = Key(owner,cid,otherMsg); val sibling = stage(store,siblingKey)
        val foreignKey = Key(other,cid,msg); val foreign = stage(store,foreignKey)
        failClosed { store.remove(key,sibling.ref) }
        assertArrayEquals(png,store.resolve(key,a.ref,a.sha256,a.size,a.type).file.readBytes())
        store.remove(key,a.ref); store.remove(key,a.ref)
        failClosed { store.resolve(key,a.ref,a.sha256,a.size,a.type) }
        assertArrayEquals(png,store.resolve(siblingKey,sibling.ref,sibling.sha256,sibling.size,sibling.type).file.readBytes())
        store.clearOwner(owner)
        failClosed { store.resolve(siblingKey,sibling.ref,sibling.sha256,sibling.size,sibling.type) }
        assertArrayEquals(png,store.resolve(foreignKey,foreign.ref,foreign.sha256,foreign.size,foreign.type).file.readBytes())
    }

    @Test fun wrongMimeOrSizeCannotCreateUsableManagedAttachment() {
        val store = OutboxMediaStore(temp.newFolder("limits"))
        failClosed { store.stage(key,"image/jpeg",png.size.toLong(),"fake.jpg") { ByteArrayInputStream(png) } }
        failClosed { store.stage(key,"image/png",png.size.toLong()+1,"synthetic.png") { ByteArrayInputStream(png) } }
        failClosed { store.stage(key,"image/png",OutboxMediaPolicy.IMAGE_MAX+1,"synthetic.png") { ByteArrayInputStream(png) } }
        assertEquals(sha(png),stage(store).sha256)
    }

    @Test fun clearOwnerRefusesUnknownFilesWithoutDeletingKnownRows() {
        val store = OutboxMediaStore(temp.newFolder("unknown"))
        val a = stage(store)
        val path = store.resolve(key,a.ref,a.sha256,a.size,a.type).file
        val unknown = File(path.parentFile,"unrelated.txt").apply { writeText("synthetic unrelated") }
        failClosed { store.clearOwner(owner) }
        assertTrue(unknown.exists())
        assertArrayEquals(png,path.readBytes())
    }
}
