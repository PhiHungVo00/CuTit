"""Smoke for the disposable AVD in the call-lab job, not a user's phone."""
import os
import sys
from pathlib import Path
import re
import subprocess
import time
import xml.etree.ElementTree as ET

PKG = "vn.edu.uit.becutit.callqa"
POST = "android.permission.POST_NOTIFICATIONS"
OUT = Path("evidence")
OUT.mkdir(exist_ok=True)


def adb(*args, raw=False):
    data = subprocess.check_output(["adb", "-s", "emulator-5554", *args], timeout=30)
    return data if raw else data.decode().strip()


def shell(*args):
    return adb("shell", *args)


if os.getenv("GITHUB_ACTIONS") != "true" or shell("getprop", "ro.kernel.qemu") != "1":
    raise SystemExit("Only the disposable CI emulator is supported")


def shot(name):
    (OUT / (name + ".png")).write_bytes(adb("exec-out", "screencap", "-p", raw=True))


def ui():
    shell("uiautomator", "dump", "/sdcard/call-ui.xml")
    return ET.fromstring(adb("exec-out", "cat", "/sdcard/call-ui.xml"))


shell("cmd", "statusbar", "expand-notifications")
for _ in range(5):
    try:
        tree = ui()
    except (ET.ParseError, subprocess.CalledProcessError):
        time.sleep(.4)
        continue
    nodes = list(tree.iter("node"))
    name = any("Lan" in n.get("text", "") for n in nodes)
    answer = next((n for n in nodes if n.get("text", "").casefold() in ("trả lời", "answer")), None)
    if sys.argv[1] == "preview":
        locale, kind = sys.argv[2:4]
        subtitle = {
            ("vi", "voice"): "Cuộc gọi thoại đến", ("vi", "video"): "Cuộc gọi video đến",
            ("en", "voice"): "Incoming voice call", ("en", "video"): "Incoming video call"
        }[locale, kind]
        required = [subtitle] + (["Trả lời", "Từ chối"] if locale == "vi" else ["Answer", "Decline"])
        texts = [n.get("text", "").casefold().strip() for n in nodes]
        if name and all(value.casefold() in texts for value in required):
            shot("09-" + locale + "-" + kind)
            shell("cmd", "statusbar", "collapse")
            print("PASS: localized Android notification and actions", locale, kind)
            break
        time.sleep(.4)
        continue
    if name and answer is not None:
        assert answer.attrib["enabled"] == "true"
        x1, y1, x2, y2 = map(int, re.findall(r"\d+", answer.attrib["bounds"]))
        shot("04-notification-" + sys.argv[1])
        shell("input", "tap", str((x1 + x2) // 2), str((y1 + y2) // 2))
        print("PASS: notification with caller name, tapped Answer")
        break
    time.sleep(.3)
else:
    shot("drawer-debug")
    raise AssertionError("Missing notification title, language, type or action")
