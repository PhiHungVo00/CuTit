package vn.edu.uit.becutit.call;

import org.junit.Test;

import static org.junit.Assert.assertEquals;

public class NotificationInitialTest {
    @Test
    public void uppercasesVietnameseAndKeepsDiacritics() {
        assertEquals("Đ", NotificationInitial.of("đỗ An"));
        assertEquals("Ễ", NotificationInitial.of("ễnh"));
        assertEquals("Ấ", NotificationInitial.of("a\u0302\u0301n"));
    }

    @Test
    public void skipsLeadingEmojiIncludingJoinedSequences() {
        assertEquals("Á", NotificationInitial.of(" 👩🏽‍🏫 Ánh"));
        assertEquals("B", NotificationInitial.of("🇻🇳 Bé"));
        assertEquals("", NotificationInitial.of("👩🏽‍🏫🌿"));
    }

    @Test
    public void preservesLettersOutsideTheBasicMultilingualPlane() {
        assertEquals("𐐀", NotificationInitial.of("𐐨na"));
    }

    @Test
    public void missingOrPlaceholderNamesHaveNoInitial() {
        assertEquals("", NotificationInitial.of(null));
        assertEquals("", NotificationInitial.of(""));
        assertEquals("", NotificationInitial.of("  "));
        assertEquals("", NotificationInitial.of("?"));
    }
}
