package vn.edu.uit.becutit.call;

/** Loại foreground service theo quyền ĐÃ CẤP (Android 14 ném SecurityException nếu khai loại chưa có quyền). */
final class CallServiceTypes {
    private CallServiceTypes() {}

    // Bằng ServiceInfo.FOREGROUND_SERVICE_TYPE_* (để test JVM không cần Android)
    static final int MEDIA_PLAYBACK = 2;
    static final int CAMERA = 64;
    static final int MICROPHONE = 128;
    static final int SHORT_SERVICE = 2048;

    /**
     * Thứ tự loại để thử startForeground. Lệnh startForegroundService mà dịch vụ dừng khi CHƯA startForeground được lần nào
     * thì Android giết app, nên từ Android 14 chốt bằng shortService (không cần quyền) rồi mới dừng. Dưới Android 11: không truyền loại.
     */
    static int[] attempts(int sdk, int types) {
        if (sdk < 30) return new int[] {0};
        int[] all = new int[3];
        int n = 0;
        all[n++] = types;
        if (types != MEDIA_PLAYBACK) all[n++] = MEDIA_PLAYBACK;
        if (sdk >= 34) all[n++] = SHORT_SERVICE;
        return java.util.Arrays.copyOf(all, n);
    }

    static int of(boolean micGranted, boolean cameraGranted, boolean video) {
        int types = 0;
        if (micGranted) types |= MICROPHONE;
        if (video && cameraGranted) types |= CAMERA;
        return types == 0 ? MEDIA_PLAYBACK : types;
    }
}
