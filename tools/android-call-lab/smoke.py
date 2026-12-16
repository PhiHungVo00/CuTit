"""Smoke for the disposable AVD in the call-lab job, not a user's phone."""
import os
from pathlib import Path
import re
import subprocess
import time
import xml.etree.ElementTree as ET

PKG = "vn.edu.uit.becutit.calllab"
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


def node(text):
    for _ in range(4):
        tree = ui()
        for n in tree.iter("node"):
            if n.get("text", "").casefold() == text.casefold():
                return n
        time.sleep(.5)
    shot("not-found")
    raise AssertionError("Cannot find " + text)


def tap(text):
    n = node(text)
    assert n.attrib["enabled"] == "true", text
    x1, y1, x2, y2 = map(int, re.findall(r"\d+", n.attrib["bounds"]))
    shell("input", "tap", str((x1 + x2) // 2), str((y1 + y2) // 2))


def count(want):
    for _ in range(12):
        active = shell("dumpsys", "notification", "--noredact").split("Ranking Config")[0]
        got = sum("NotificationRecord(" in line and ("pkg=" + PKG + " ") in line and
                  "tag=call:" in line for line in active.splitlines()
                  if line.strip().startswith("NotificationRecord("))
        if got == want:
            return
        time.sleep(.4)
    print([line.strip() for line in active.splitlines() if PKG in line and "NotificationRecord(" in line][:4])
    shot("count-failure")
    raise AssertionError(f"expected {want} active calls, got {got}")


def launch():
    shell("am", "start", "-W", "-n", PKG + "/vn.edu.uit.becutit.MainActivity")


adb("install", "-r", "CuTit-ThuChuong.apk")
shell("input", "keyevent", "KEYCODE_WAKEUP")
shell("wm", "dismiss-keyguard")
shell("wm", "size", "1080x2400")
shell("wm", "density", "390")
launch()
node("Thông báo đang tắt")
assert node("Thử gọi thoại").attrib["enabled"] == "false"
shot("01-no-permission")
shell("pm", "grant", PKG, POST)
launch()
node("Đã bật thông báo cuộc gọi")
shot("02-ready")
tap("Thử gọi thoại")
count(1)
shell("cmd", "statusbar", "expand-notifications")
# AVD GPU runs at variable speed. An active NotificationRecord alone is not a
# visual assertion: wait until the notification shade actually shows our caller.
node("Mai · Bản thử")
time.sleep(.8)
shot("03-voice")
shell("cmd", "statusbar", "collapse")
time.sleep(.5)
tap("Dừng chuông")
count(0)
tap("Thử lời mời đến sau khi hủy")
time.sleep(1)
count(0)
shot("04-stale")
tap("Thử gọi video")
count(1)
shell("cmd", "statusbar", "expand-notifications")
# AVD GPU runs at variable speed. An active NotificationRecord alone is not a
# visual assertion: wait until the notification shade actually shows our caller.
node("Mai · Bản thử")
time.sleep(.8)
shot("05-video")
shell("cmd", "statusbar", "collapse")
shell("pm", "revoke", PKG, POST)
launch()
node("Thông báo đang tắt")
assert node("Thử gọi video").attrib["enabled"] == "false"
count(0)
shot("06-revoked")
print("PASS: blocked -> grant -> voice -> end -> stale -> video -> revoke.")
