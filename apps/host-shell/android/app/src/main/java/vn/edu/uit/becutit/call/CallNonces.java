package vn.edu.uit.becutit.call;

import android.content.Context;
import android.content.SharedPreferences;

import java.util.Map;

/**
 * Nonce của thông báo đang đổ chuông, lưu bền trong bộ nhớ riêng của app: bấm nút có thể mở app nguội, sau khi tiến trình
 * đã vẽ thông báo bị hủy.
 */
final class CallNonces {
    private CallNonces() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences("becutit.callNonces", Context.MODE_PRIVATE);
    }

    static synchronized String issue(Context ctx, String callId) {
        SharedPreferences p = prefs(ctx);
        long now = System.currentTimeMillis();
        Map<String, ?> states = p.getAll();
        if (!IncomingCallRules.canIssue(states, callId, now)) return null;
        String nonce = IncomingCallRules.newNonce();
        prune(p, states, now).putString(callId, IncomingCallRules.nonceEntry(nonce, now + IncomingCallRules.NONCE_MS)).apply();
        return nonce;
    }

    private static SharedPreferences.Editor prune(SharedPreferences p, Map<String, ?> states, long now) {
        SharedPreferences.Editor e = p.edit();
        for (Map.Entry<String, ?> old : states.entrySet()) {
            Object v = old.getValue();
            if (!(v instanceof String) || IncomingCallRules.nonceExpired((String) v, now)) e.remove(old.getKey());
        }
        return e;
    }

    /** Đúng nonce thì nhận MỘT lần rồi bỏ; sai nonce không đụng tới bản đã lưu. */
    static synchronized boolean consume(Context ctx, String callId, String given) {
        if (!IncomingCallRules.nonceMatches(prefs(ctx).getString(callId, null), given, System.currentTimeMillis())) return false;
        close(ctx, callId);
        return true;
    }

    /** Giữ dấu đóng qua lần khởi động lại, lâu hơn TTL 30 giây của lời mời. */
    static synchronized void close(Context ctx, String callId) {
        SharedPreferences p = prefs(ctx);
        long now = System.currentTimeMillis();
        prune(p, p.getAll(), now).remove(callId)
                .putString(IncomingCallRules.closedKey(callId), IncomingCallRules.nonceEntry("", now + IncomingCallRules.NONCE_MS))
                .apply();
    }
}
