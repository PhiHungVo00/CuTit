package vn.edu.uit.becutit;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

import vn.edu.uit.becutit.call.CallForegroundService;
import vn.edu.uit.becutit.call.CallPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Activity được dựng lại (hệ thống giết tiến trình) vẫn mang intent cũ, Capacitor sẽ phát lại cho plugin:
        // đừng Trả lời/Từ chối lần nữa
        if (savedInstanceState != null) CallPlugin.dropCallAction(getIntent());
        // Plugin nội bộ của app phải đăng ký TRƯỚC super.onCreate
        registerPlugin(SystemBarsPlugin.class);
        registerPlugin(AppSettingsPlugin.class);
        registerPlugin(AudioEnvPlugin.class);
        registerPlugin(PushSupportPlugin.class);
        registerPlugin(CallPlugin.class);
        // Tiến trình trước bị hủy giữa cuộc gọi: đừng để máy kẹt chế độ thoại
        CallForegroundService.restoreStaleAudio(this);
        // Plugin riêng theo flavor (play: không có; apk: cầu nối cài APK) — source set src/<flavor>
        FlavorPlugins.register(this);
        // Kênh thông báo phải có trước khi FCM gửi bất cứ thông báo nào (cả khi app đóng, mở nguội)
        NotificationChannels.ensure(this);
        super.onCreate(savedInstanceState);
    }
}
