"""Temporary overlay only: no Android QA code or packaged artifact in the user's normal app."""
import os
from pathlib import Path
from shutil import copyfile
import subprocess

if (os.getenv("GITHUB_ACTIONS") != "true" or os.getenv("GITHUB_HEAD_REF") != "qa/two-account-android-calls"
        or os.getenv("GITHUB_BASE_REF") != "fix/android-push-consent" or os.getenv("APP_FLOW_TEST") != "two-account-avd"
        or Path.cwd() != Path(os.environ["GITHUB_WORKSPACE"]) / "temp-app"):
    raise SystemExit("Run only in the disposable QA pull-request job")
app = Path("apps/host-shell/android/app")
assert not list(app.rglob("google-services.json"))
# #222 header-only fixture applied to disposable build only.
subprocess.run(["git", "apply", "tools/qa-app-calls/header.patch"], check=True)


def replace(path, old, new):
    p = Path(path)
    txt = p.read_text()
    assert txt.count(old) == 1, (path, old)
    p.write_text(txt.replace(old, new))


# Inbox visual candidate: preserve the empty state and the untouched #213 consent and actions.
replace("apps/mfe-social/src/chat/ConversationList.tsx",
        "      <MaiHero eyebrow={t('hero.list')} title={t('hero.listTitle')} prop=\"letter-note-prop\" />",
        "      {items.length === 0 && <MaiHero eyebrow={t('hero.list')} title={t('hero.listTitle')} prop=\"letter-note-prop\" />}")

# Exact #172 Android visuals and #224 peer handoff on the same base. The service retains #213's permission checks.
call = "java/vn/edu/uit/becutit/call/"
for rel in ["main/" + call + x + ".java" for x in ["CallPlugin", "CallNonces", "IncomingCallRules", "IncomingCallNotification"]] + [
        "test/" + call + "IncomingCallRulesTest.java", "main/res/drawable/ic_stat_incoming_call.xml",
        "main/res/values-night/colors.xml", "main/res/values-vi/strings.xml", "main/res/values/colors.xml",
        "main/res/values/strings.xml"]:
    dest = app / "src" / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    copyfile(Path("../pinned-172") / dest, dest)
# Only the two host wiring files overlap #213's independent consent work.
for path in ["apps/host-shell/src/shell/IncomingCallHost.tsx", "apps/host-shell/src/shell/IncomingCallHost.test.tsx",
             "apps/mfe-social/src/call/IncomingCall.tsx", "apps/host-shell/src/screens/ban-be/FriendCallRoute.test.tsx",
             "apps/host-shell/src/native/callHint.ts", "apps/host-shell/src/native/callHint.test.ts",
             "apps/host-shell/src/screens/ban-be/FriendCallRoute.tsx", "apps/mfe-social/src/call/CallScreen.tsx",
             "apps/mfe-social/src/call/Call.test.tsx", "packages/native/src/call.ts", "packages/native/test/call.test.mjs"]:
    copyfile(Path("../pinned-172") / path, path)
subprocess.run(["git", "apply", "tools/qa-app-calls/peer.patch"], check=True)
subprocess.run(["git", "apply", "tools/qa-app-calls/layout.patch"], check=True)
replace(app / "src/main" / call / "IncomingCallMessagingService.java",
        "CallNonces.forget(this, ended);", "CallNonces.close(this, ended);")
replace(app / "build.gradle", 'applicationId "vn.edu.uit.becutit"', 'applicationId "vn.edu.uit.becutit.callqa"')
with open(app / "build.gradle", "a") as gradle:
    gradle.write('\nandroidComponents { beforeVariants(selector().all()) { v -> v.enable = (v.name == "playDebug") } }\n')
replace(app / "src/debug/AndroidManifest.xml", '<application android:networkSecurityConfig="@xml/network_security_config" />',
        '''<application android:networkSecurityConfig="@xml/network_security_config">
        <receiver android:name="vn.edu.uit.becutit.call.QaDelivery"
                  android:exported="true" android:permission="android.permission.DUMP" />
    </application>''')
receiver = app / "src/debug" / call / "QaDelivery.java"
receiver.parent.mkdir(parents=True, exist_ok=True)
copyfile(Path(__file__).with_name('QaDelivery.java'), receiver)

# Substitute only Firebase SDK token issuance. Permission, storage, registration POST,
# owner checks, notification, PendingIntent, Capacitor and WebRTC still use the app.
bridge = Path("packages/native/src/push.ts")
replace(bridge, "configured: async () => supportedNow() && (await support().isConfigured()).configured,",
        "configured: async () => supportedNow(),")
replace(bridge, "await p.register();", "token = 'synthetic-device-for-android-ci'; fan(tokenCbs, token);")
replace(bridge, "await plugin.unregister();", "void 0; // no Firebase in this ephemeral job")
