package vn.edu.uit.becutit;

import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.view.View;

import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;

import vn.edu.uit.becutit.call.CallForegroundService;
import vn.edu.uit.becutit.call.CallPlugin;

public class MainActivity extends BridgeActivity {
    private static volatile boolean visible;
    public static boolean isVisible() { return visible; }

    @Override public void onResume() {
        super.onResume();
        visible = true;
    }

    @Override public void onStop() {
        visible = false;
        super.onStop();
    }

    private void discardOldMessage(Intent intent) {
        if (intent == null) return;
        if (intent.hasExtra("pushConsentId") &&
                !PushConsent.accepts(this, intent.getStringExtra("pushConsentId"))) {
            intent.setData(null).setAction(Intent.ACTION_MAIN);
        }
        if (intent.hasExtra(AnnouncementRules.EXTRA_CONSENT) &&
                !PushConsent.acceptsAnnouncement(this, intent.getStringExtra(AnnouncementRules.EXTRA_CONSENT))) {
            intent.setData(null).setAction(Intent.ACTION_MAIN);
        }
    }

    @Override public void onNewIntent(Intent intent) {
        discardOldMessage(intent);
        super.onNewIntent(intent);
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        discardOldMessage(getIntent());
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
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM && bridge != null) {
            // Capacitor 7 tự chừa thanh hệ thống và tai thỏ nhưng không tính bàn phím
            // khi Android 15 vẽ sát mép. Chỉ bù phần IME còn thiếu ở khung ngoài.
            View frame = (View) bridge.getWebView().getParent();
            int bottom = frame.getPaddingBottom();
            ViewCompat.setOnApplyWindowInsetsListener(frame, (view, insets) -> {
                int bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()).bottom;
                int ime = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom;
                view.setPadding(view.getPaddingLeft(), view.getPaddingTop(), view.getPaddingRight(), bottom + Math.max(0, ime - bars));
                return insets;
            });
            ViewCompat.requestApplyInsets(frame);
        }
    }
}
