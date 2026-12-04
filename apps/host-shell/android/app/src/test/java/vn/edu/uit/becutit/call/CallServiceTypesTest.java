package vn.edu.uit.becutit.call;

import static org.junit.Assert.assertArrayEquals;

import org.junit.Test;

public class CallServiceTypesTest {
    private static final int MIC = CallServiceTypes.MICROPHONE;
    private static final int PLAY = CallServiceTypes.MEDIA_PLAYBACK;
    private static final int SHORT = CallServiceTypes.SHORT_SERVICE;

    /** Hai lần startForeground cùng lỗi mà dịch vụ dừng luôn thì hệ thống giết app: Android 14 còn loại shortService (không cần quyền) */
    @Test
    public void attemptsEndWithShortServiceOnAndroid14() {
        assertArrayEquals(new int[] {MIC, PLAY, SHORT}, CallServiceTypes.attempts(34, MIC));
        assertArrayEquals(new int[] {PLAY, SHORT}, CallServiceTypes.attempts(35, PLAY));
    }

    @Test
    public void olderVersions() {
        assertArrayEquals(new int[] {MIC, PLAY}, CallServiceTypes.attempts(33, MIC));
        // dưới Android 11 không truyền loại
        assertArrayEquals(new int[] {0}, CallServiceTypes.attempts(29, MIC));
    }
}
