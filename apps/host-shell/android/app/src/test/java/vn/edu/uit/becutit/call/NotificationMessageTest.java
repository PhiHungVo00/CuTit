package vn.edu.uit.becutit.call;

import org.junit.Test;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

public class NotificationMessageTest {
    @Test
    public void shortensVietnameseTemplates() {
        String name = "Đỗ Mỹ Linh";
        assertLine(name, "Tin nhắn mới từ " + name, "Vừa nhắn cho bạn");
        assertLine(name, name + " đã gửi ảnh", "Vừa gửi bạn một tấm ảnh");
        assertLine(name, name + " đã gửi tin nhắn thoại", "Vừa gửi bạn một tin nhắn thoại");
    }

    @Test
    public void shortensEnglishTemplates() {
        String name = "An: Nguyễn";
        assertLine(name, "New message from " + name, "Sent you a message");
        assertLine(name, name + " sent a photo", "Sent you a photo");
        assertLine(name, name + " sent a voice message", "Sent you a voice message");
    }

    @Test
    public void keepsEveryCharacterAfterTheFullPreviewPrefix() {
        assertLine("An: Nguyễn", "An: Nguyễn:  Hẹn 8:30 nhé!\n🌿", " Hẹn 8:30 nhé!\n🌿");
        assertLine("An: Nguyễn", "An: Nguyễn:  See you at 8:30. ", " See you at 8:30. ");
        assertLine("An: Nguyễn", "An: Nguyễn: ", "");
    }

    @Test
    public void keepsOriginalBodyWithoutExposingUnconfirmedSender() {
        assertAnonymous("An", "Bạn có tin nhắn mới");
        assertAnonymous("An", "You have a new message");
        assertAnonymous("An", "New message from Anna");
        assertAnonymous("An", "An đã gửi tệp");
        assertAnonymous("An", "An:Nguyễn: bí mật");
        assertAnonymous("An", "An gửi: nội dung");
        assertAnonymous("An", null);
        assertAnonymous("An", "");
    }

    @Test
    public void treatsMissingOrPlaceholderNameAsAnonymous() {
        assertAnonymous("?", "New message from ?");
        assertAnonymous(" ?", " ?: Hẹn gặp nhé");
        assertAnonymous("", ": Hello");
        assertAnonymous("  ", "  : Hello");
        assertAnonymous(null, "New message");
    }

    private static void assertLine(String name, String body, String expectedLine) {
        NotificationMessage message = NotificationMessage.format(name, body);
        assertEquals(name, message.senderName);
        assertEquals(expectedLine, message.line);
    }

    private static void assertAnonymous(String name, String body) {
        NotificationMessage message = NotificationMessage.format(name, body);
        assertNull(message.senderName);
        assertEquals(body, message.line);
    }
}
