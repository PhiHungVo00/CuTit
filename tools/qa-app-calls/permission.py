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



decision = sys.argv[1]
assert decision in ('allow', 'deny')
for _ in range(5):
    try:
        nodes = list(ui().iter("node"))
    except (ET.ParseError, subprocess.CalledProcessError):
        time.sleep(.4)
        continue
    if not any("nearby devices" in n.get("text", "").casefold() for n in nodes):
        time.sleep(.35)
        continue
    target = next((n for n in nodes if n.get("package", "").endswith("permissioncontroller")
                   and n.get("resource-id", "").endswith(":id/permission_" + decision + "_button")), None)
    if target is not None:
        assert target.attrib["enabled"] == "true"
        x1, y1, x2, y2 = map(int, re.findall(r"\d+", target.attrib["bounds"]))
        shot("05-bluetooth-" + decision)
        shell("input", "tap", str((x1+x2)//2), str((y1+y2)//2))
        time.sleep(.6)
        state = shell("dumpsys", "package", PKG)
        assert ("android.permission.BLUETOOTH_CONNECT: granted=" + ("true" if decision == "allow" else "false")) in state
        print("PASS: Android nearby devices prompt", decision)
        break
    time.sleep(.35)
else:
    shot("permission-debug")
    raise AssertionError("Missing expected Android nearby devices dialog")
