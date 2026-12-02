package vn.edu.uit.becutit;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugin nội bộ của app phải đăng ký TRƯỚC super.onCreate
        registerPlugin(SystemBarsPlugin.class);
        registerPlugin(AppSettingsPlugin.class);
        registerPlugin(AudioEnvPlugin.class);
        registerPlugin(PushSupportPlugin.class);
        // Plugin riêng theo flavor (play: không có; apk: cầu nối cài APK) — source set src/<flavor>
        FlavorPlugins.register(this);
        // Kênh thông báo phải có trước khi FCM gửi bất cứ thông báo nào (cả khi app đóng, mở nguội)
        NotificationChannels.ensure(this);
        super.onCreate(savedInstanceState);
    }
}
