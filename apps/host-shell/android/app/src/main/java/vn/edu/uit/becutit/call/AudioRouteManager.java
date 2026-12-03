package vn.edu.uit.becutit.call;

/**
 * Định tuyến âm thanh của một cuộc gọi (logic thuần, test được trên JVM; phần Android ở {@link AndroidAudioPort}).
 * Vào cuộc gọi: nhớ chế độ cũ (lưu bền), đặt MODE_IN_COMMUNICATION. Ra: trả chế độ cũ. Tiến trình bị hủy giữa chừng thì
 * không có mã nào chạy được, nên lần mở app sau gọi {@link #restoreStale()}.
 */
final class AudioRouteManager {
    static final int MODE_NORMAL = 0;
    static final int MODE_IN_COMMUNICATION = 3;

    interface Port {
        int getMode();
        void setMode(int mode);
        boolean hasWired();
        boolean hasBluetooth();
        void apply(String route);
        void clear();
    }

    interface Store {
        /** Chế độ cần trả lại; null = không có cuộc gọi dở */
        Integer load();
        void save(Integer mode);
    }

    private final Port port;
    private final Store store;
    private boolean active;
    private boolean video;
    private boolean speaker;

    AudioRouteManager(Port port, Store store) {
        this.port = port;
        this.store = store;
    }

    String enter(boolean videoCall) {
        if (!active) {
            Integer stale = store.load();
            int previous = stale != null ? stale : port.getMode();
            // WebRTC của WebView thường đã tự đặt chế độ thoại trước ta: khi đó chế độ cần trả về là bình thường
            if (previous == MODE_IN_COMMUNICATION) previous = MODE_NORMAL;
            store.save(previous);
            active = true;
            video = videoCall;
            speaker = videoCall;
        }
        port.setMode(MODE_IN_COMMUNICATION);
        return route();
    }

    String setSpeaker(boolean on) {
        if (!active) return null;
        speaker = on;
        String r = on ? "speaker" : headsetOrEarpiece();
        port.apply(r);
        return r;
    }

    /** Tai nghe cắm/rút: có tai nghe thì dùng tai nghe; rút hết thì về mặc định của cuộc gọi (video = loa ngoài). */
    String devicesChanged() {
        if (!active) return null;
        speaker = !port.hasWired() && !port.hasBluetooth() && video;
        return route();
    }

    private String headsetOrEarpiece() {
        if (port.hasBluetooth()) return "bluetooth";
        return port.hasWired() ? "wired" : "earpiece";
    }

    private String route() {
        String r = headsetOrEarpiece();
        if (r.equals("earpiece") && speaker) r = "speaker";
        port.apply(r);
        return r;
    }

    void exit() {
        if (!active) return;
        active = false;
        restore();
    }

    /** Gọi khi mở app mà không có cuộc gọi nào đang chạy. */
    void restoreStale() {
        if (!active && store.load() != null) restore();
    }

    private void restore() {
        Integer previous = store.load();
        port.clear();
        port.setMode(previous != null ? previous : MODE_NORMAL);
        store.save(null);
    }
}
