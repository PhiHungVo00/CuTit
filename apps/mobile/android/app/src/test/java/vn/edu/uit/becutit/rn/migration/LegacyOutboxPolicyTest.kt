package vn.edu.uit.becutit.rn.migration

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import vn.edu.uit.becutit.rn.migration.LegacyOutboxPolicy.BlobMeta
import vn.edu.uit.becutit.rn.migration.LegacyOutboxPolicy.MediaMeta
import vn.edu.uit.becutit.rn.migration.LegacyOutboxPolicy.Row

class LegacyOutboxPolicyTest {
    private val cid = "11111111-1111-4111-8111-111111111111"
    private val id = "22222222-2222-4222-8222-222222222222"
    private val id2 = "33333333-3333-4333-8333-333333333333"
    private val id3 = "44444444-4444-4444-8444-444444444444"
    private val text = Row(cid,id,"text","synthetic", "pending",null,0,1,null,null,null,null)
    private val image = Row(cid,id2,"image",null,"failed","attachment_invalid",1,2,null,null,MediaMeta(1,1,null,null),BlobMeta(0,"image/png",69,"image.png"))
    private val voice = Row(cid,id3,"voice",null,"pending",null,0,3,null,null,MediaMeta(null,null,1200,listOf(0,255)),BlobMeta(1,"audio/webm; codecs=opus",2000,"voice.webm"))
    @Test fun exactOwnerRowsCanBeRepresentedWithoutInventingFields() {
        assertTrue(LegacyOutboxPolicy.validSet(listOf(text,image,voice)))
        assertTrue(LegacyOutboxPolicy.valid(image.copy(blob=null,attachmentId=id3,attachmentUploadedAt=20)))
        assertTrue(LegacyOutboxPolicy.validSet(emptyList()))
    }
    @Test fun unknownOrUnsupportedOwnedRowsFailClosed() {
        assertFalse(LegacyOutboxPolicy.valid(text.copy(cid="../other")))
        assertFalse(LegacyOutboxPolicy.valid(text.copy(body="")))
        assertFalse(LegacyOutboxPolicy.valid(text.copy(body="x".repeat(4001))))
        assertFalse(LegacyOutboxPolicy.valid(text.copy(status="sent")))
        assertFalse(LegacyOutboxPolicy.valid(text.copy(createdAt=Long.MAX_VALUE)))
        assertFalse(LegacyOutboxPolicy.valid(text.copy(attempts=-1)))
        assertFalse(LegacyOutboxPolicy.valid(image.copy(blob=null)))
        assertFalse(LegacyOutboxPolicy.valid(image.copy(blob=BlobMeta(0,"application/octet-stream",69,"x"))))
        assertFalse(LegacyOutboxPolicy.valid(image.copy(blob=BlobMeta(0,"image/png",2L*1024*1024+1,"x"))))
        assertFalse(LegacyOutboxPolicy.valid(image.copy(blob=BlobMeta(0,"audio/mp4",69,"x"))))
        assertFalse(LegacyOutboxPolicy.valid(image.copy(meta=MediaMeta(1281,1,null,null))))
        assertFalse(LegacyOutboxPolicy.valid(voice.copy(meta=MediaMeta(null,null,120001,listOf(256)))))
        assertFalse(LegacyOutboxPolicy.valid(voice.copy(meta=MediaMeta(null,null,12,List(65){0}))))
    }
    @Test fun duplicateClientIdsOrBlobHandlesCannotStage() {
        assertFalse(LegacyOutboxPolicy.validSet(listOf(text,text.copy(body="changed"))))
        assertFalse(LegacyOutboxPolicy.validSet(listOf(image,voice.copy(blob=BlobMeta(0,"audio/webm",2000,"x")))))
        assertFalse(LegacyOutboxPolicy.validSet(List(201){text}))
    }
}
