"""Temporary overlay only: no Android QA code or packaged artifact in the user's normal app."""
import os
from pathlib import Path
from shutil import copyfile
import subprocess

if (os.getenv("GITHUB_ACTIONS") != "true" or os.getenv("GITHUB_HEAD_REF") != "qa/two-account-android-calls"
        or os.getenv("GITHUB_BASE_REF") != "fix/android-call-participant-current" or os.getenv("APP_FLOW_TEST") != "two-account-avd"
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

subprocess.run(["git", "apply", "tools/qa-app-calls/inbox.patch"], check=True)

# The PR base already includes the actual Android port and authorized peer lookup.
# Keep only the separate call-preparation layout fixture, never a replacement for the call code.
call = "java/vn/edu/uit/becutit/call/"
subprocess.run(["git", "apply", "tools/qa-app-calls/layout.patch"], check=True)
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
