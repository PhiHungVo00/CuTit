package vn.edu.uit.becutit.call;

import java.text.Normalizer;

final class NotificationInitial {
    private NotificationInitial() {}

    /** Lấy chữ đầu, bỏ qua emoji và giữ các dấu tổ hợp đi theo chữ. */
    static String of(String name) {
        if (name == null) return "";
        for (int offset = 0; offset < name.length();) {
            int codePoint = name.codePointAt(offset);
            offset += Character.charCount(codePoint);
            if (!Character.isLetter(codePoint)) continue;

            StringBuilder letter = new StringBuilder().appendCodePoint(Character.toUpperCase(codePoint));
            while (offset < name.length()) {
                int mark = name.codePointAt(offset);
                int type = Character.getType(mark);
                if (type != Character.NON_SPACING_MARK && type != Character.COMBINING_SPACING_MARK
                        && type != Character.ENCLOSING_MARK) break;
                letter.appendCodePoint(mark);
                offset += Character.charCount(mark);
            }
            return Normalizer.normalize(letter, Normalizer.Form.NFC);
        }
        return "";
    }
}
