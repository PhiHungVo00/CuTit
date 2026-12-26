package vn.edu.uit.becutit.call;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.Log;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

import vn.edu.uit.becutit.MainActivity;
import vn.edu.uit.becutit.R;

/**
 * Giữ cuộc gọi khi app ra nền (Android 14 buộc phải có foreground service đúng loại để tiếp tục dùng micro/camera) và giữ
 * chế độ âm thanh thoại. Thông báo "đang gọi" có nút Kết thúc. START_NOT_STICKY: không tự sống lại khi không còn WebView.
 */
public class CallForegroundService extends Service {
    private static final String CHANNEL = "ongoing_call";
    private static final int NOTIFICATION_ID = 4201;
    static final String ACTION_START = "vn.edu.uit.becutit.call.START";
    static final String ACTION_STOP = "vn.edu.uit.becutit.call.STOP";
    static final String ACTION_HANGUP = "vn.edu.uit.becutit.call.HANGUP";
    static final String EXTRA_TITLE = "title";
    static final String EXTRA_PEER = "peer";
    static final String EXTRA_HANGUP = "hangupLabel";
    static final String EXTRA_VIDEO = "video";

    /** Plugin nghe để báo xuống JS (nút Kết thúc, đổi tuyến) */
    interface Events {
        void onHangup();
        void onRoute(String route);
    }

    static volatile Events events;
    private static volatile CallForegroundService instance;

    private AndroidAudioPort port;
    private int lastStartId;
    private AudioRouteManager routes;
    private AudioDeviceCallback deviceCallback;

    static boolean isRunning() {
        return instance != null;
    }

    /** Đổi loa trong/ngoài của cuộc gọi đang chạy; null nếu không có cuộc gọi */
    static String setSpeaker(boolean on) {
        CallForegroundService s = instance;
        return s == null || s.routes == null ? null : s.routes.setSpeaker(on);
    }

    /** Lúc mở app: tiến trình trước bị hủy giữa cuộc gọi thì trả lại chế độ âm thanh */
    public static void restoreStaleAudio(Context ctx) {
        if (instance != null) return;
        AndroidAudioPort p = new AndroidAudioPort(ctx);
        new AudioRouteManager(p, p).restoreStale();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        port = new AndroidAudioPort(this);
        routes = new AudioRouteManager(port, port);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        lastStartId = startId;
        String action = intent == null ? null : intent.getAction();
        if (ACTION_START.equals(action)) {
            begin(intent);
        } else {
            if (ACTION_HANGUP.equals(action)) {
                Events e = events;
                if (e != null) e.onHangup();
            }
            finish();
        }
        return START_NOT_STICKY;
    }

    private boolean granted(String permission) {
        return ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED;
    }

    private void begin(Intent intent) {
        boolean video = intent.getBooleanExtra(EXTRA_VIDEO, false);
        Notification n = notification(intent);
        int types = CallServiceTypes.of(granted(Manifest.permission.RECORD_AUDIO), granted(Manifest.permission.CAMERA), video);
        // Hệ thống từ chối loại micro/camera (vd. bật khi đã ra nền) thì thử loại kế tiếp
        int started = -1;
        for (int type : CallServiceTypes.attempts(Build.VERSION.SDK_INT, types)) {
            try {
                ServiceCompat.startForeground(this, NOTIFICATION_ID, n, type);
                started = type;
                break;
            } catch (RuntimeException e) {
                Log.w("CallService", "startForeground bị từ chối, loại " + type, e);
            }
        }
        // shortService chỉ để giữ đúng hợp đồng startForeground: không giữ được cuộc gọi, dừng ngay
        if (started < 0 || started == CallServiceTypes.SHORT_SERVICE) {
            finish();
            return;
        }
        report(routes.enter(video));
        if (deviceCallback == null) {
            deviceCallback = new AudioDeviceCallback() {
                @Override
                public void onAudioDevicesAdded(AudioDeviceInfo[] added) {
                    if (hasHeadset(added)) report(routes.devicesChanged());
                }

                @Override
                public void onAudioDevicesRemoved(AudioDeviceInfo[] removed) {
                    if (hasHeadset(removed)) report(routes.devicesChanged());
                }
            };
            port.audioManager().registerAudioDeviceCallback(deviceCallback, new Handler(Looper.getMainLooper()));
        }
    }

    /** Chỉ tai nghe mới đổi tuyến: đổi chế độ âm thanh cũng làm danh sách thiết bị trong máy thay đổi */
    private static boolean hasHeadset(AudioDeviceInfo[] devices) {
        for (AudioDeviceInfo d : devices) {
            int t = d.getType();
            if (d.isSink() && (t == AudioDeviceInfo.TYPE_WIRED_HEADSET || t == AudioDeviceInfo.TYPE_WIRED_HEADPHONES
                    || t == AudioDeviceInfo.TYPE_USB_HEADSET || t == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || t == 26)) return true;
        }
        return false;
    }

    private void report(String route) {
        Events e = events;
        if (e != null && route != null) e.onRoute(route);
    }

    private Notification notification(Intent intent) {
        String title = text(intent, EXTRA_TITLE, getString(R.string.app_name));
        String peer = text(intent, EXTRA_PEER, getString(R.string.app_name));
        String hangup = text(intent, EXTRA_HANGUP, getString(android.R.string.cancel));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            // Mức thấp: không kêu chuông giữa cuộc gọi
            if (nm != null) nm.createNotificationChannel(new NotificationChannel(CHANNEL, title, NotificationManager.IMPORTANCE_LOW));
        }
        PendingIntent open = PendingIntent.getActivity(this, 0,
                new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent end = PendingIntent.getService(this, 1,
                new Intent(this, CallForegroundService.class).setAction(ACTION_HANGUP), PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_ongoing_call)
                .setColor(getColor(R.color.call_answer))
                .setLargeIcon(NotificationBadge.draw(this, intent.getStringExtra(EXTRA_PEER)))
                .setContentTitle(title)
                .setContentText(peer)
                .setContentIntent(open)
                .addAction(R.drawable.ic_action_end_call, hangup, end)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
                .build();
    }

    private static String text(Intent i, String key, String fallback) {
        String v = i.getStringExtra(key);
        return v == null || v.isEmpty() ? fallback : v;
    }

    private void release() {
        if (deviceCallback != null) {
            port.audioManager().unregisterAudioDeviceCallback(deviceCallback);
            deviceCallback = null;
        }
        routes.exit();
    }

    private void finish() {
        release();
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        // kèm startId: lệnh bật mới đang chờ thì dịch vụ không bị dừng trước khi nó kịp startForeground
        stopSelf(lastStartId);
    }

    /** Vuốt app khỏi danh sách gần đây: WebView mất, cuộc gọi hết */
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        finish();
    }

    @Override
    public void onDestroy() {
        release();
        instance = null;
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
