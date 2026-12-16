package vn.edu.uit.becutit.call;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.webkit.WebView;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.WebViewListener;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;
import java.util.List;

import vn.edu.uit.becutit.PushConsent;

/** Cầu nối JS (packages/native/src/call.ts) cho dịch vụ cuộc gọi. */
@CapacitorPlugin(
        name = "CallBridge",
        permissions = {
                @Permission(alias = "mic", strings = {Manifest.permission.RECORD_AUDIO}),
                @Permission(alias = "camera", strings = {Manifest.permission.CAMERA}),
                @Permission(alias = "bluetooth", strings = {Manifest.permission.BLUETOOTH_CONNECT}),
                @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS})
        })
public class CallPlugin extends Plugin implements CallForegroundService.Events {
    @Override
    public void load() {
        CallForegroundService.events = this;
        stopOrphan();
    }

    /**
     * Activity đang hiển thị (kéo thanh thông báo không tính là rời app). Bật ở onResume, KHÔNG ở onStart: app đang nền bị
     * nút thông báo mở lại thì Android gọi onStart TRƯỚC onNewIntent (đã đo trên AVD API 35).
     */
    private boolean visible;

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        visible = true;
    }

    @Override
    protected void handleOnStop() {
        super.handleOnStop();
        visible = false;
    }

    /**
     * Nút trên thông báo cuộc gọi đến mở MainActivity. Capacitor cũng gọi hàm này với intent lúc mở nguội
     * (BridgeActivity.load), nên một chỗ này lo cả app đang chạy lẫn app đã tắt.
     */
    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        String action = intent.getAction();
        if (!isCallAction(action)) return;
        // Mở lại từ màn đa nhiệm gửi lại intent cũ: đừng trả lời/từ chối lần nữa
        boolean replay = (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        String callId = intent.getStringExtra(IncomingCallRules.EXTRA_CALL_ID);
        String consentId = intent.getStringExtra(IncomingCallRules.EXTRA_CONSENT);
        String nonce = intent.getStringExtra(IncomingCallRules.EXTRA_NONCE);
        String conversationId = intent.getStringExtra(IncomingCallRules.EXTRA_CONVERSATION);
        boolean video = intent.getBooleanExtra(IncomingCallRules.EXTRA_VIDEO, false);
        dropCallAction(intent);
        if (replay || !IncomingCallRules.isId(callId) || !IncomingCallRules.isId(consentId)) return;
        synchronized (PushConsent.class) {
            if (!PushConsent.accepts(getContext(), consentId) || !CallNonces.consume(getContext(), callId, nonce)) return;
            IncomingCallNotification.cancel(getContext(), callId);
        }
        JSObject ret = new JSObject();
        ret.put("action", IncomingCallRules.ACTION_ANSWER.equals(action) ? "answer" : "decline");
        ret.put("callId", callId);
        // Mã cục bộ để kiểm lần đồng ý gốc khi JS bắt đầu nghe. Không đưa lên URL.
        ret.put("consentId", consentId);
        if (IncomingCallRules.ACTION_ANSWER.equals(action) && IncomingCallRules.isId(conversationId)) {
            ret.put("conversationId", conversationId);
        }
        ret.put("video", video);
        ret.put("inApp", visible);
        // giữ lại tới khi JS nghe (mở nguội)
        notifyListeners("callAction", ret, true);
    }

    private static boolean isCallAction(String action) {
        return IncomingCallRules.ACTION_ANSWER.equals(action) || IncomingCallRules.ACTION_DECLINE.equals(action);
    }

    public static void dropCallAction(Intent intent) {
        if (intent == null || !isCallAction(intent.getAction())) return;
        intent.setAction(Intent.ACTION_MAIN);
        // Dọn sớm, kể cả khi khôi phục Activity cũ hoặc đã đổi/tắt lần đồng ý.
        intent.removeExtra(IncomingCallRules.EXTRA_CONVERSATION);
        intent.removeExtra(IncomingCallRules.EXTRA_CONSENT);
        intent.removeExtra(IncomingCallRules.EXTRA_NONCE);
        intent.removeExtra(IncomingCallRules.EXTRA_CALL_ID);
        intent.removeExtra(IncomingCallRules.EXTRA_VIDEO);
    }

    private void stopOrphan() {
        if (CallForegroundService.isRunning()) stopService();
    }

    @Override
    protected void handleOnDestroy() {
        // Activity bị hủy thì WebView (và cuộc gọi) không còn
        stopService();
        if (CallForegroundService.events == this) CallForegroundService.events = null;
    }

    private boolean watchingReload;

    /**
     * WebView tải lại thì JS mất cuộc gọi (plugin không dựng lại): dịch vụ còn chạy là mồ côi. Đăng ký ở lần bật đầu, KHÔNG
     * ở load(): Capacitor gán lại danh sách listener SAU khi nạp plugin nên đăng ký sớm bị mất.
     */
    private void watchReload() {
        if (watchingReload) return;
        watchingReload = true;
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public void onPageStarted(WebView webView) {
                stopOrphan();
            }
        });
    }

    @PluginMethod
    public void start(PluginCall call) {
        watchReload();
        Intent i = new Intent(getContext(), CallForegroundService.class)
                .setAction(CallForegroundService.ACTION_START)
                .putExtra(CallForegroundService.EXTRA_TITLE, call.getString("title", ""))
                .putExtra(CallForegroundService.EXTRA_PEER, call.getString("peerName", ""))
                .putExtra(CallForegroundService.EXTRA_HANGUP, call.getString("hangupLabel", ""))
                .putExtra(CallForegroundService.EXTRA_VIDEO, Boolean.TRUE.equals(call.getBoolean("video", false)));
        try {
            ContextCompat.startForegroundService(getContext(), i);
            call.resolve();
        } catch (RuntimeException e) {
            call.reject("call service refused");
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        stopService();
        call.resolve();
    }

    private void stopService() {
        // Gửi lệnh qua onStartCommand để luôn xử lý SAU lệnh bật (tránh "did not call startForeground")
        try {
            getContext().startService(new Intent(getContext(), CallForegroundService.class).setAction(CallForegroundService.ACTION_STOP));
        } catch (RuntimeException e) {
            getContext().stopService(new Intent(getContext(), CallForegroundService.class));
        }
    }

    @PluginMethod
    public void setSpeaker(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            JSObject ret = new JSObject();
            String route = CallForegroundService.setSpeaker(on);
            if (route != null) {
                ret.put("route", route);
                onRoute(route);
            }
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void requestCallPermissions(PluginCall call) {
        List<String> ask = new ArrayList<>();
        ask.add("mic");
        if (Boolean.TRUE.equals(call.getBoolean("video", false))) ask.add("camera");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) ask.add("bluetooth");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) ask.add("notifications");
        ask.removeIf(alias -> getPermissionState(alias) == PermissionState.GRANTED);
        if (ask.isEmpty()) permissionsDone(call);
        else requestPermissionForAliases(ask.toArray(new String[0]), call, "permissionsDone");
    }

    @PermissionCallback
    private void permissionsDone(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("mic", state("mic"));
        ret.put("camera", state("camera"));
        ret.put("bluetooth", Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? state("bluetooth") : "granted");
        call.resolve(ret);
    }

    private String state(String alias) {
        return getPermissionState(alias) == PermissionState.GRANTED ? "granted" : "denied";
    }

    @Override
    public void onHangup() {
        // Không giữ lại sự kiện: nếu giữ, nút Kết thúc của cuộc cũ sẽ tới người nghe của cuộc SAU và cúp máy ngay
        notifyListeners("hangup", new JSObject());
    }

    @Override
    public void onRoute(String route) {
        JSObject ret = new JSObject();
        ret.put("route", route);
        notifyListeners("routeChanged", ret);
    }
}
