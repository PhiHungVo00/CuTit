package vn.edu.uit.becutit.call;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import org.junit.Test;

public class AudioRouteManagerTest {
    static final int NORMAL = 0, IN_COMM = 3;

    static class FakeAudio implements AudioRouteManager.Port {
        int mode = NORMAL;
        boolean wired, bluetooth;
        String route;

        public int getMode() { return mode; }
        public void setMode(int m) { mode = m; }
        public boolean hasWired() { return wired; }
        public boolean hasBluetooth() { return bluetooth; }
        public void apply(String r) { route = r; }
        public void clear() { route = null; }
    }

    static class FakeStore implements AudioRouteManager.Store {
        Integer saved;

        public Integer load() { return saved; }
        public void save(Integer m) { saved = m; }
    }

    private final FakeAudio audio = new FakeAudio();
    private final FakeStore store = new FakeStore();
    private final AudioRouteManager manager = new AudioRouteManager(audio, store);

    @Test
    public void vaoCuocGoi_datCheDoThoai_raThiTraVeCheDoCu() {
        audio.mode = 2;
        manager.enter(false);
        assertEquals(IN_COMM, audio.mode);
        assertEquals("earpiece", audio.route);
        manager.exit();
        assertEquals(2, audio.mode);
        assertNull(audio.route);
        assertNull(store.saved);
    }

    @Test
    public void webRtcDaDatCheDoThoaiTruoc_raThiVeBinhThuong() {
        audio.mode = IN_COMM;
        manager.enter(false);
        manager.exit();
        assertEquals(NORMAL, audio.mode);
    }

    @Test
    public void goiVideo_macDinhLoaNgoai_vaDoiLoa() {
        manager.enter(true);
        assertEquals("speaker", audio.route);
        assertEquals("earpiece", manager.setSpeaker(false));
        assertEquals("speaker", manager.setSpeaker(true));
    }

    @Test
    public void taiNgheCamRut_tuDoiTuyen() {
        manager.enter(false);
        audio.wired = true;
        assertEquals("wired", manager.devicesChanged());
        audio.wired = false;
        assertEquals("earpiece", manager.devicesChanged());
        audio.bluetooth = true;
        assertEquals("bluetooth", manager.devicesChanged());
    }

    @Test
    public void camTaiNgheKhiDangLoaNgoai_chuyenSangTaiNghe_rutRaThiLaiLoaNgoaiNhuCuocGoiVideo() {
        manager.enter(true);
        audio.wired = true;
        assertEquals("wired", manager.devicesChanged());
        audio.wired = false;
        assertEquals("speaker", manager.devicesChanged());
    }

    @Test
    public void tienTrinhBiHuyGiuaChung_lanMoAppSauTraLaiCheDoCu() {
        manager.enter(false);
        // tiến trình chết: không gọi exit; đối tượng mới đọc cờ đã lưu
        new AudioRouteManager(audio, store).restoreStale();
        assertEquals(NORMAL, audio.mode);
        assertNull(store.saved);
    }

    @Test
    public void khongCoCuocGoiDo_restoreStaleKhongDungToiCheDo() {
        audio.mode = IN_COMM;
        manager.restoreStale();
        assertEquals(IN_COMM, audio.mode);
    }

    @Test
    public void goiEnterHaiLan_exitMotLanVanTraDungCheDoCu_exitThuaKhongSao() {
        audio.mode = 2;
        manager.enter(false);
        manager.enter(false);
        manager.exit();
        assertEquals(2, audio.mode);
        audio.mode = 1;
        manager.exit();
        assertEquals(1, audio.mode);
        assertNull(manager.devicesChanged());
    }

    @Test
    public void loaiDichVuNen_theoQuyenDaCap() {
        assertEquals(CallServiceTypes.MICROPHONE, CallServiceTypes.of(true, true, false));
        assertEquals(CallServiceTypes.MICROPHONE | CallServiceTypes.CAMERA, CallServiceTypes.of(true, true, true));
        assertEquals(CallServiceTypes.MICROPHONE, CallServiceTypes.of(true, false, true));
        // chỉ nghe (không có quyền micro): không được khai loại micro, nếu không Android 14 ném SecurityException
        assertEquals(CallServiceTypes.MEDIA_PLAYBACK, CallServiceTypes.of(false, false, false));
        assertEquals(CallServiceTypes.CAMERA, CallServiceTypes.of(false, true, true));
    }
}
