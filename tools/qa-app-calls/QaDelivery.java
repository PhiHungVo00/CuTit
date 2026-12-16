package vn.edu.uit.becutit.call;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.util.Base64;
import com.google.firebase.messaging.RemoteMessage;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;

/** Exists in the CI-only playDebug sandbox, not an app module source set. */
public final class QaDelivery extends BroadcastReceiver {
    private static final class ReceiverService extends IncomingCallMessagingService {
        ReceiverService(Context context) { attachBaseContext(context); }
    }

    @Override public void onReceive(Context context, Intent intent) {
        if ((context.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) == 0 ||
                !"vn.edu.uit.becutit.callqa".equals(context.getPackageName())) return;
        try {
            String arg = intent.getStringExtra("testdata");
            if (arg == null || arg.length() > 4096) return;
            JSONObject data = new JSONObject(new String(Base64.decode(arg, Base64.URL_SAFE), StandardCharsets.UTF_8));
            RemoteMessage.Builder message = new RemoteMessage.Builder("ci-local");
            Iterator<String> keys = data.keys();
            while (keys.hasNext()) {
                String key = keys.next();
                message.addData(key, data.getString(key));
            }
            new ReceiverService(context.getApplicationContext()).onMessageReceived(message.build());
            setResultCode(17);
        } catch (Exception error) {
            setResultCode(1);
        }
    }
}
