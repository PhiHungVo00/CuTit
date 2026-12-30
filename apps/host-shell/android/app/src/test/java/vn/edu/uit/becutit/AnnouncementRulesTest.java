package vn.edu.uit.becutit;

import org.junit.Test;

import java.util.HashMap;
import java.util.Map;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;

public class AnnouncementRulesTest {
    private static final String BID = "11111111-1111-1111-1111-111111111111";
    private static final String CID = "22222222-2222-2222-2222-222222222222";

    private static Map<String, String> valid() {
        Map<String, String> data = new HashMap<>();
        data.put("type", "announcement");
        data.put("broadcastId", BID);
        data.put("consentId", CID);
        data.put("title", "  Bé Cu Tít  ");
        data.put("body", "Có bài mới\n\thôm nay!");
        data.put("path", "/luyen-tap-chung");
        return data;
    }

    @Test
    public void parsesValidAnnouncementAndCleansWhitespace() {
        AnnouncementRules.Announcement a = AnnouncementRules.parse(valid());
        assertNotNull(a);
        assertEquals(BID, a.broadcastId);
        assertEquals(CID, a.consentId);
        assertEquals("Bé Cu Tít", a.title);
        assertEquals("Có bài mới hôm nay!", a.body);
        assertEquals("/luyen-tap-chung", a.path);
        assertEquals("ann:" + BID, AnnouncementRules.tag(BID));
        assertEquals("becutit://app/luyen-tap-chung", AnnouncementRules.deepLink(a.path));
    }

    @Test
    public void rejectsInvalidTypeIdsOrEmptyBody() {
        Map<String, String> d = valid();
        d.put("type", "msg");
        assertNull(AnnouncementRules.parse(d));

        d = valid();
        d.put("broadcastId", "not-a-uuid");
        assertNull(AnnouncementRules.parse(d));

        d = valid();
        d.put("consentId", "");
        assertNull(AnnouncementRules.parse(d));

        d = valid();
        d.put("body", "   ");
        assertNull(AnnouncementRules.parse(d));
    }

    @Test
    public void enforcesFixedWhitelistPaths() {
        String[] bad = { "https://evil.example", "/../admin", "/tin-nhan/123", "/?x=1", "", null };
        for (String p : bad) {
            Map<String, String> d = valid();
            d.put("path", p);
            assertNull("Should reject " + p, AnnouncementRules.parse(d));
        }
        assertEquals("becutit://app/", AnnouncementRules.deepLink("https://evil.example"));
    }
}
