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

    static String issue(Context ctx, String callId) {
        SharedPreferences p = prefs(ctx);
        long now = System.currentTimeMillis();
        SharedPreferences.Editor e = p.edit();
        for (Map.Entry<String, ?> old : p.getAll().entrySet()) {
            Object v = old.getValue();
            if (!(v instanceof String) || IncomingCallRules.nonceExpired((String) v, now)) e.remove(old.getKey());
        }
        String nonce = IncomingCallRules.newNonce();
        e.putString(callId, IncomingCallRules.nonceEntry(nonce, now + IncomingCallRules.NONCE_MS)).apply();
        return nonce;
    }

    /** Đúng nonce thì nhận MỘT lần rồi bỏ; sai nonce không đụng tới bản đã lưu. */
    static boolean consume(Context ctx, String callId, String given) {
        if (!IncomingCallRules.nonceMatches(prefs(ctx).getString(callId, null), given, System.currentTimeMillis())) return false;
        forget(ctx, callId);
        return true;
    }

    static void forget(Context ctx, String callId) {
        prefs(ctx).edit().remove(callId).apply();
    }
}
