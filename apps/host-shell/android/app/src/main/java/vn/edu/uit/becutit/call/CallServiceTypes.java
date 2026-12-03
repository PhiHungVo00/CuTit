package vn.edu.uit.becutit.call;

/** Loại foreground service theo quyền ĐÃ CẤP (Android 14 ném SecurityException nếu khai loại chưa có quyền). */
final class CallServiceTypes {
    private CallServiceTypes() {}

    // Bằng ServiceInfo.FOREGROUND_SERVICE_TYPE_* (để test JVM không cần Android)
    static final int MEDIA_PLAYBACK = 2;
    static final int CAMERA = 64;
    static final int MICROPHONE = 128;

    static int of(boolean micGranted, boolean cameraGranted, boolean video) {
        int types = 0;
        if (micGranted) types |= MICROPHONE;
        if (video && cameraGranted) types |= CAMERA;
        return types == 0 ? MEDIA_PLAYBACK : types;
    }
}
