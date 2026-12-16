package vn.edu.uit.becutit.call;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.core.app.NotificationManagerCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

import vn.edu.uit.becutit.NotificationChannels;

/** Chỉ có trong ứng dụng thử riêng. Không nhận dữ liệu để tạo cuộc gọi từ Intent. */
public abstract class CallLabScreen extends Activity {
    private static final int INK = 0xff422c22;
    private static final int GREEN = 0xff286249;
    private LinearLayout content;
    private TextView permission;
    private TextView status;
    private Button grant;
    private Button voice;
    private Button video;
    private String lastId;
    private boolean lastVideo;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        NotificationChannels.ensure(this);
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(0xfffbf3e4);
        content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(20), dp(18), dp(20), dp(28));
        scroll.addView(content);
        ViewCompat.setOnApplyWindowInsetsListener(scroll, (view, insets) -> {
            Insets pad = insets.getInsets(WindowInsetsCompat.Type.systemBars()
                    | WindowInsetsCompat.Type.displayCutout());
            view.setPadding(pad.left, pad.top, pad.right, pad.bottom);
            return insets;
        });
        setContentView(scroll);
        ViewCompat.getWindowInsetsController(scroll).setAppearanceLightStatusBars(true);
        ViewCompat.getWindowInsetsController(scroll).setAppearanceLightNavigationBars(true);
        note("BÉ CU TÍT   /   BẢN THỬ", 13, GREEN, true);
        note("Thử chuông cuộc gọi", 25, INK, true);
        note("Chỉ thử trên máy này. Không gọi cho người khác, không dùng micro hay camera.", 15, INK, false);
        permission = note("", 15, GREEN, true);
        grant = button("Cho phép thông báo", true, ignored -> allow());
        voice = button("Thử gọi thoại", true, ignored -> ring(false, false));
        video = button("Thử gọi video", true, ignored -> ring(true, false));
        status = note("Chọn một kiểu gọi, rồi kéo thanh thông báo xuống để thử Trả lời hoặc Từ chối.", 16, INK, false);
        button("Dừng chuông", false, ignored -> {
            if (lastId != null) end(lastId);
            status.setText("Đã dừng thử trên máy này.");
        });
        button("Thử lời mời đến sau khi hủy", false, ignored -> ring(false, true));
        button("Cài đặt thông báo", false, ignored -> settings());
        note("Android quyết định âm lượng, rung và chế độ im lặng. Bản thử không kiểm tra đường truyền Firebase.", 14, INK, false);
        if (state != null) {
            lastId = state.getString("id");
            lastVideo = state.getBoolean("video");
            status.setText(state.getCharSequence("status", status.getText()));
        } else {
            handleAction(getIntent());
        }
    }

    @Override protected void onSaveInstanceState(Bundle out) {
        out.putString("id", lastId);
        out.putBoolean("video", lastVideo);
        out.putCharSequence("status", status.getText());
        super.onSaveInstanceState(out);
    }

    @Override protected void onNewIntent(Intent incoming) {
        super.onNewIntent(incoming);
        handleAction(incoming);
    }

    private void handleAction(Intent i) {
        boolean answer = IncomingCallRules.ACTION_ANSWER.equals(i.getAction());
        if (!answer && !IncomingCallRules.ACTION_DECLINE.equals(i.getAction())) return;
        if ((i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        String id = i.getStringExtra(IncomingCallRules.EXTRA_CALL_ID);
        if (!IncomingCallRules.isId(id) ||
                !CallNonces.consume(this, id, i.getStringExtra(IncomingCallRules.EXTRA_NONCE))) return;
        IncomingCallNotification.cancel(this, id);
        lastId = id;
        lastVideo = i.getBooleanExtra(IncomingCallRules.EXTRA_VIDEO, false);
        status.setText((answer ? "Đã chọn Trả lời" : "Đã chọn Từ chối")
                + (lastVideo ? " · video." : " · thoại.") + " Không có phiên gọi thật.");
    }

    @Override protected void onResume() {
        super.onResume();
        refresh();
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        super.onRequestPermissionsResult(code, names, results);
        refresh();
    }

    private boolean refresh() {
        boolean app = NotificationManagerCompat.from(this).areNotificationsEnabled();
        boolean channel = true;
        boolean quiet = false;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel c = getSystemService(NotificationManager.class).getNotificationChannel("calls");
            channel = c != null && c.getImportance() != NotificationManager.IMPORTANCE_NONE;
            quiet = channel && (c.getSound() == null || c.getImportance() < NotificationManager.IMPORTANCE_DEFAULT);
        }
        boolean enabled = app && channel;
        permission.setText(!app ? "Thông báo đang tắt" : !channel ? "Kênh cuộc gọi đang tắt"
                : quiet ? "Kênh cuộc gọi không phát âm" : "Đã bật thông báo cuộc gọi");
        grant.setVisibility(enabled ? View.GONE : View.VISIBLE);
        grant.setText(!app && Build.VERSION.SDK_INT >= 33 ? "Cho phép thông báo" : "Mở cài đặt");
        voice.setEnabled(enabled);
        video.setEnabled(enabled);
        voice.setAlpha(enabled ? 1f : 0.45f);
        video.setAlpha(enabled ? 1f : 0.45f);
        if (!enabled && lastId != null) end(lastId);
        return enabled;
    }

    private void allow() {
        if (Build.VERSION.SDK_INT >= 33 &&
                checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
        } else settings();
    }

    private void settings() {
        if (Build.VERSION.SDK_INT >= 26 && NotificationManagerCompat.from(this).areNotificationsEnabled()) {
            startActivity(new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()).putExtra(Settings.EXTRA_CHANNEL_ID, "calls"));
        } else {
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    android.net.Uri.parse("package:" + getPackageName())));
        }
    }

    private void end(String id) {
        Map<String, String> event = new HashMap<>();
        event.put("type", "call_end");
        event.put("callId", id);
        String closed = IncomingCallRules.endedCallId(event);
        if (closed != null) {
            CallNonces.close(this, closed);
            IncomingCallNotification.cancel(this, closed);
        }
    }

    private void ring(boolean isVideo, boolean late) {
        if (!refresh()) {
            status.setText("Cần bật thông báo trước khi thử.");
            return;
        }
        if (lastId != null) end(lastId);
        lastId = UUID.randomUUID().toString();
        lastVideo = isVideo;
        if (late) end(lastId);
        Map<String, String> data = new HashMap<>();
        data.put("type", "call");
        data.put("callId", lastId);
        data.put("callKind", isVideo ? "video" : "voice");
        data.put("fromName", "Mai · Bản thử");
        data.put("body", "Mai · Bản thử đang gọi");
        data.put("answerLabel", "Trả lời");
        data.put("declineLabel", "Từ chối");
        IncomingCallRules.Invite invite = IncomingCallRules.parse(data);
        try {
            IncomingCallNotification.show(this, invite, IncomingCallRules.remainingMs(0, System.currentTimeMillis()));
            status.setText(late ? "Đã thử gửi sau khi hủy. Không được có chuông hay thông báo mới."
                    : "Mở thanh thông báo để thử Trả lời hoặc Từ chối. Tự dừng sau 45 giây.");
        } catch (SecurityException denied) {
            refresh();
            status.setText("Không thể gửi. Hãy kiểm tra quyền thông báo.");
        }
    }

    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }

    private TextView note(String text, int size, int color, boolean strong) {
        TextView label = new TextView(this);
        label.setText(text);
        label.setTextColor(color);
        label.setTextSize(size);
        if (strong) label.setTypeface(Typeface.DEFAULT_BOLD);
        label.setPadding(0, dp(6), 0, dp(6));
        content.addView(label);
        return label;
    }

    private Button button(String text, boolean primary, View.OnClickListener click) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setTextColor(primary ? 0xffffffff : GREEN);
        b.setTextSize(16);
        b.setGravity(Gravity.CENTER);
        b.setMinHeight(dp(50));
        b.setPadding(dp(12), dp(10), dp(12), dp(10));
        GradientDrawable fill = new GradientDrawable();
        fill.setColor(primary ? GREEN : 0xfffffcf4);
        fill.setCornerRadius(dp(16));
        fill.setStroke(dp(1), primary ? GREEN : 0xffc6d1ba);
        b.setBackground(fill);
        b.setOnClickListener(click);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = dp(8);
        content.addView(b, params);
        return b;
    }
}
