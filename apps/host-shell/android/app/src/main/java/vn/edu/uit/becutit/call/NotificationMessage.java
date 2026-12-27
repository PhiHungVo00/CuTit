package vn.edu.uit.becutit.call;

/** Chỉ đưa tên lên tiêu đề và huy hiệu khi thân thông báo xác nhận đúng tên đó. */
final class NotificationMessage {
    final String senderName;
    final String line;

    private NotificationMessage(String senderName, String line) {
        this.senderName = senderName;
        this.line = line;
    }

    static NotificationMessage format(String fromName, String body) {
        if (fromName != null && !fromName.trim().isEmpty() && !"?".equals(fromName.trim()) && body != null) {
            String previewPrefix = fromName + ": ";
            if (body.startsWith(previewPrefix)) {
                return new NotificationMessage(fromName, body.substring(previewPrefix.length()));
            }
            if (body.equals("Tin nhắn mới từ " + fromName)) {
                return new NotificationMessage(fromName, "Vừa nhắn cho bạn");
            }
            if (body.equals("New message from " + fromName)) {
                return new NotificationMessage(fromName, "Sent you a message");
            }
            if (body.equals(fromName + " đã gửi ảnh")) {
                return new NotificationMessage(fromName, "Vừa gửi bạn một tấm ảnh");
            }
            if (body.equals(fromName + " sent a photo")) {
                return new NotificationMessage(fromName, "Sent you a photo");
            }
            if (body.equals(fromName + " đã gửi tin nhắn thoại")) {
                return new NotificationMessage(fromName, "Vừa gửi bạn một tin nhắn thoại");
            }
            if (body.equals(fromName + " sent a voice message")) {
                return new NotificationMessage(fromName, "Sent you a voice message");
            }
        }
        return new NotificationMessage(null, body);
    }
}
