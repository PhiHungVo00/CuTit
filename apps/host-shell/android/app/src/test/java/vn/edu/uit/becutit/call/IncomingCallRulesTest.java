package vn.edu.uit.becutit.call;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.util.HashMap;
import java.util.Map;
import org.junit.Test;

public class IncomingCallRulesTest {
    private static final String ID = "8a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

    private static Map<String, String> data() {
        Map<String, String> d = new HashMap<>();
        d.put("type", "call");
        d.put("callId", ID);
        d.put("callKind", "video");
        d.put("body", "An đang gọi");
        d.put("answerLabel", "Trả lời");
        d.put("declineLabel", "Từ chối");
        return d;
    }

    @Test
    public void conversationIdMustBeValidAndIndependentOfVisibleText() {
        Map<String, String> d = data();
        assertNull(IncomingCallRules.parse(d).conversationId);
        d.put("cid", "../x?name=test");
        assertNull(IncomingCallRules.parse(d).conversationId);
        String cid = "56a05cf3-fe57-4444-8096-ff497444cd79";
        d.put("cid", cid);
        assertEquals(cid, IncomingCallRules.parse(d).conversationId);
    }

    @Test
    public void consentMustComeFromTheOriginalEnvelope() {
        Map<String, String> d = data();
        d.put("cid", ID);
        assertNull(IncomingCallRules.parse(d).consentId);
        d.put("consentId", "not-a-grant");
        assertNull(IncomingCallRules.parse(d).consentId);
        String id = "499cd291-6a54-4ba7-98bf-530ec559c6b3";
        d.put("consentId", id);
        assertEquals(id, IncomingCallRules.parse(d).consentId);
    }

    @Test
    public void parsesCallData() {
        IncomingCallRules.Invite i = IncomingCallRules.parse(data());
        assertEquals(ID, i.callId);
        assertTrue(i.video);
        assertEquals("An đang gọi", i.body);
        assertEquals("Trả lời", i.answerLabel);
        assertEquals("Từ chối", i.declineLabel);
    }

    @Test
    public void callTypeUsesAppLanguageEvenWhenDeviceLanguageDiffers() {
        Map<String, String> d = data();
        d.put("fromName", "Answer");
        assertEquals("vi", IncomingCallRules.parse(d).labelLanguage());
        d.put("answerLabel", "Answer");
        d.put("declineLabel", "Decline");
        assertEquals("en", IncomingCallRules.parse(d).labelLanguage());
        d.put("declineLabel", "Reject");
        assertNull(IncomingCallRules.parse(d).labelLanguage());
    }

    @Test
    public void matchesBothAppLanguagesForVoiceAndVideo() {
        for (boolean video : new boolean[] {false, true}) {
            for (boolean vi : new boolean[] {false, true}) {
                Map<String, String> input = data();
                input.put("callKind", video ? "video" : "voice");
                input.put("answerLabel", vi ? "Trả lời" : "Answer");
                input.put("declineLabel", vi ? "Từ chối" : "Decline");
                IncomingCallRules.Invite invite = IncomingCallRules.parse(input);
                assertEquals(video, invite.video);
                assertEquals(vi ? "vi" : "en", invite.labelLanguage());
            }
        }
    }

    @Test
    public void callerTitleKeepsVisibleNameForVideoAndVoice() {
        Map<String, String> d = data();
        d.put("fromName", "An");
        assertEquals("An", IncomingCallRules.parse(d).callerTitle("Bé Cu Tít"));
        d.put("callKind", "voice");
        d.put("body", "Lan Anh is calling");
        d.put("fromName", "Lan Anh");
        IncomingCallRules.Invite voice = IncomingCallRules.parse(d);
        assertFalse(voice.video);
        assertEquals("Lan Anh", voice.callerTitle("Bé Cu Tít"));
    }

    @Test
    public void callerTitleDoesNotRevealHiddenMetadataOrSendEmptyPerson() {
        Map<String, String> d = data();
        assertEquals("An đang gọi", IncomingCallRules.parse(d).callerTitle("Bé Cu Tít"));
        d.put("fromName", "Lan");
        d.put("body", "Incoming call");
        assertEquals("Incoming call", IncomingCallRules.parse(d).callerTitle("Bé Cu Tít"));
        d.put("body", " ");
        assertEquals("Bé Cu Tít", IncomingCallRules.parse(d).callerTitle("Bé Cu Tít"));
        d.put("fromName", "?");
        d.put("body", "? is calling");
        assertEquals("Bé Cu Tít", IncomingCallRules.parse(d).callerTitle("Bé Cu Tít"));
    }

    /** Gateway cũ (chưa gửi chữ) hoặc dữ liệu hỏng: không vẽ thông báo thiếu chữ, không nhận id lạ */
    @Test
    public void rejectsOtherOrBrokenData() {
        for (String key : new String[] {"type", "callId", "body", "answerLabel", "declineLabel"}) {
            Map<String, String> d = data();
            d.remove(key);
            assertNull(key, IncomingCallRules.parse(d));
        }
        Map<String, String> msg = data();
        msg.put("type", "msg");
        assertNull(IncomingCallRules.parse(msg));
        Map<String, String> bad = data();
        bad.put("callId", "../x");
        assertNull(IncomingCallRules.parse(bad));
    }

    /** Nút sống đúng 45 giây kể từ lúc Gateway gửi, không phải từ lúc máy nhận */
    @Test
    public void ringTimeCountsFromSentTime() {
        assertEquals(45_000, IncomingCallRules.remainingMs(0, 1_000_000));
        assertEquals(35_000, IncomingCallRules.remainingMs(990_000, 1_000_000));
        // FCM không giao tin quá TTL 30 giây: tuổi lớn hơn là do đồng hồ máy chạy nhanh, vẫn phải đổ chuông
        assertEquals(15_000, IncomingCallRules.remainingMs(900_000, 1_000_000));
        // đồng hồ máy chậm hơn máy chủ: không kéo dài quá 45 giây
        assertEquals(45_000, IncomingCallRules.remainingMs(1_100_000, 1_000_000));
    }

    @Test
    public void tagAndRequestCodesAreDistinct() {
        assertEquals("call:" + ID, IncomingCallRules.tag(ID));
        assertNotEquals(IncomingCallRules.requestCode(ID, IncomingCallRules.ACTION_ANSWER), IncomingCallRules.requestCode(ID, IncomingCallRules.ACTION_DECLINE));
    }

    /** Gateway báo cuộc gọi đã hết: chỉ nhận đúng loại và id đúng dạng */
    @Test
    public void parsesCallEnd() {
        Map<String, String> d = new HashMap<>();
        d.put("type", "call_end");
        d.put("callId", ID);
        assertEquals(ID, IncomingCallRules.endedCallId(d));
        d.put("callId", "../x");
        assertNull(IncomingCallRules.endedCallId(d));
        assertNull(IncomingCallRules.endedCallId(data()));
        assertNull(IncomingCallRules.parse(d));
    }

    @Test
    public void endedCallCannotRingAgainEvenIfTheInviteIsDeliveredLast() {
        Map<String, String> states = new HashMap<>();
        assertTrue(IncomingCallRules.canRing(states, ID, 10_000));
        states.put(IncomingCallRules.closedKey(ID), IncomingCallRules.nonceEntry("", 85_000));
        assertFalse(IncomingCallRules.canRing(states, ID, 10_001));
        assertFalse(IncomingCallRules.canRing(states, ID, 40_000));
        assertTrue(IncomingCallRules.canRing(states, ID, 85_001));
    }

    @Test
    public void repeatedInviteCannotReplaceLiveButtonsOrReopenClosedCall() {
        Map<String, String> states = new HashMap<>();
        String nonce = IncomingCallRules.newNonce();
        assertTrue(IncomingCallRules.canIssue(states, ID, 10_000));
        states.put(ID, IncomingCallRules.nonceEntry(nonce, 85_000));
        assertFalse(IncomingCallRules.canIssue(states, ID, 10_001));
        assertTrue(IncomingCallRules.nonceMatches(states.get(ID), nonce, 10_001));
        assertTrue(IncomingCallRules.canIssue(states, ID, 85_001));
        states.remove(ID);
        states.put(IncomingCallRules.closedKey(ID), IncomingCallRules.nonceEntry("", 100_000));
        assertFalse(IncomingCallRules.canIssue(states, ID, 85_002));
        assertTrue(IncomingCallRules.canIssue(states, ID, 100_001));
    }

    @Test
    public void closingOneCallDoesNotBlockAnotherOrOverwriteItsAction() {
        String other = "9a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
        Map<String, String> states = new HashMap<>();
        String nonce = IncomingCallRules.newNonce();
        states.put(other, IncomingCallRules.nonceEntry(nonce, 85_000));
        states.put(IncomingCallRules.closedKey(ID), IncomingCallRules.nonceEntry("", 85_000));
        assertNotEquals(ID, IncomingCallRules.closedKey(ID));
        assertTrue(IncomingCallRules.canRing(states, other, 10_001));
        assertTrue(IncomingCallRules.nonceMatches(states.get(other), nonce, 10_001));
    }

    /** MainActivity exported: nút chỉ được nhận khi intent mang đúng nonce của thông báo còn hạn */
    @Test
    public void nonceMustMatchAndNotExpire() {
        String nonce = IncomingCallRules.newNonce();
        assertTrue(nonce.matches("[0-9a-f]{32}"));
        assertNotEquals(nonce, IncomingCallRules.newNonce());
        String entry = IncomingCallRules.nonceEntry(nonce, 1_000);
        assertTrue(IncomingCallRules.nonceMatches(entry, nonce, 999));
        assertFalse(IncomingCallRules.nonceMatches(entry, nonce, 1_001));
        assertFalse(IncomingCallRules.nonceMatches(entry, IncomingCallRules.newNonce(), 999));
        assertFalse(IncomingCallRules.nonceMatches(entry, null, 999));
        assertFalse(IncomingCallRules.nonceMatches(entry, "", 999));
        assertFalse(IncomingCallRules.nonceMatches(null, nonce, 999));
        assertFalse(IncomingCallRules.nonceMatches("rác", nonce, 999));
        assertTrue(IncomingCallRules.nonceExpired(entry, 1_001));
        assertFalse(IncomingCallRules.nonceExpired(entry, 999));
        assertTrue(IncomingCallRules.nonceExpired("rác", 999));
    }
}
