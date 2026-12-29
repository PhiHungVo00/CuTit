#!/usr/bin/env python3
"""Compare the iOS bridge's actual portable compositor with genuine Web outputs.

Generate the goldens by calling Web chibiArt.avatarImage/exportChibi in a real
browser, not by invoking this renderer. Each <code>.png in web-preview and
web-opaque is the Web preview and its exact background composition; web-jpeg
contains the actual Web export. Requires Pillow, numpy and a local C++17 compiler.
This portable check is not an iOS Xcode/device build or ImageIO encoding test.
"""
from __future__ import annotations
import argparse
import base64
import hashlib
import io
import json
import pathlib
import re
import struct
import subprocess
import tempfile

import numpy as np
from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
MOBILE = HERE.parent.parent
ASSETS = MOBILE / "android/app/src/main/assets/avatar"
IOS = MOBILE / "ios"
RECIPES = [
    "00000110", "50402000", "00100110", "00000111",
    "10000110", "20000110", "30000110", "40000110", "50000110", "60000110", "70000110",
    "01000110", "02000110", "03000110", "60100000", "60200000", "60300000", "60400000",
    "00010110", "53011010", "71012111", "00020110", "53021010", "71022111",
    "00001000", "00002000", "00003000", "21421000", "70423111", "33212011",
    "00000100", "00000010", "00000000",
]
BACKGROUNDS = [(230,238,224), (250,236,212), (236,232,243), (224,237,244)]


def metrics(a: np.ndarray, b: np.ndarray) -> tuple[float, float]:
    a, b = a.astype(np.float32), b.astype(np.float32)
    # Compare premultiplied bytes, so invisible transparent RGB is not an error.
    a[:, :, :3] *= a[:, :, 3:4] / 255
    b[:, :, :3] *= b[:, :, 3:4] / 255
    d = np.abs(a-b)
    return float(np.mean(d)), float(np.mean(np.max(d, axis=2) > 16) * 100)


def verify_xcode_assets() -> None:
    project = (IOS / "BeCuTit.xcodeproj/project.pbxproj").read_text()
    reference = re.search(
        r'(\w+) /\* avatar \*/ = \{isa = PBXFileReference; lastKnownFileType = folder; '
        r'name = avatar; path = "([^"]+)"; sourceTree = SOURCE_ROOT; \};', project)
    assert reference and (IOS / reference[2]).resolve() == ASSETS.resolve()
    source = re.search(r'(\w+) /\* CuTitChibiAvatar.mm in Sources \*/ = \{isa = PBXBuildFile;', project)
    helper = re.search(r'(\w+) /\* CuTitChibiAvatarIO.mm in Sources \*/ = \{isa = PBXBuildFile;', project)
    resources = re.search(r'(\w+) /\* avatar in Resources \*/ = \{isa = PBXBuildFile;', project)
    assert source and helper and resources
    source_phase = project[project.index("/* Begin PBXSourcesBuildPhase section */"):project.index("/* End PBXSourcesBuildPhase section */")]
    assert source[1] in source_phase and helper[1] in source_phase
    assert resources[1] in project[project.index("/* Begin PBXResourcesBuildPhase section */"):project.index("/* End PBXResourcesBuildPhase section */")]
    assert (IOS / "BeCuTit/CuTitChibiAvatar.mm").is_file()
    assert (IOS / "BeCuTit/CuTitChibiAvatarIO.mm").is_file()
    assert "CuTitChibiAvatarRenderer" in (IOS / "BeCuTit/CuTitChibiAvatar.mm").read_text()
    assert (IOS / "BeCuTit/CuTitChibiRaster.hpp").is_file()
    assert len(list(ASSETS.rglob("*.webp"))) == 37


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--web-goldens", required=True, type=pathlib.Path)
    parser.add_argument("--compiler", default="c++")
    args = parser.parse_args()
    golden = args.web_goldens
    verify_xcode_assets()
    native_test=(MOBILE.parent.parent/".github/rn-ios/CuTitChibiAvatarTests.mm").read_text()
    samples={}
    for line in native_test.splitlines():
        match=re.match(r'  \{"(\d{8})",',line)
        if match:
            samples[match[1]]=re.findall(r'\{(\d+),(\d+),\{([\d,]+)\},\{([\d,]+)\}\}',line)
    assert set(samples)==set(RECIPES) and all(len(s)==3 for s in samples.values())
    worst_sample_png=0
    worst_sample_jpeg=0
    with tempfile.TemporaryDirectory(prefix="cutit-avatar-raster-") as t:
        tmp = pathlib.Path(t)
        raw = tmp / "raw"
        for path in ASSETS.rglob("*.webp"):
            with Image.open(path) as src:
                decoded = src.convert("RGBA")
                out = raw / (str(path.relative_to(ASSETS))+".rgba")
                out.parent.mkdir(parents=True, exist_ok=True)
                out.write_bytes(struct.pack("<ii", *decoded.size)+decoded.tobytes())
        binary = tmp / "portable"
        subprocess.run([args.compiler, "-std=c++17", "-O2", "-Wall", "-Wextra", "-Werror",
                        str(HERE/"portable.cpp"), "-o", str(binary)], check=True)
        report = {}
        for mode in ("preview", "opaque"):
            out = tmp/mode
            out.mkdir()
            subprocess.run([str(binary), str(raw), str(out), mode, *RECIPES], check=True)
            worst_mae, worst_pixels = 0., 0.
            max_jpeg = 0
            for code in RECIPES:
                a = np.fromfile(out/(code+".rgba"), dtype=np.uint8).reshape(256,256,4)
                with Image.open(golden/("web-"+mode)/(code+".png")) as g:
                    b = np.asarray(g.convert("RGBA"))
                mae, pixels = metrics(a, b)
                # Raster differences are limited to subpixel antialiasing/color rounding.
                assert mae <= 1.0 and pixels <= .5, (mode, code, mae, pixels)
                worst_mae, worst_pixels = max(worst_mae,mae), max(worst_pixels,pixels)
                if mode == "preview":
                    assert np.any(a[:,:,3] == 0) and a[:,:,3].max() >= 254
                    assert abs(int(a[:,:,3].max()) - int(b[:,:,3].max())) <= 1
                    for x, y, rgba, _ in samples[code]:
                        x,y=int(x),int(y)
                        expected=np.array([int(v) for v in rgba.split(",")])
                        web=b[y,x].astype(float); web[:3]*=web[3]/255
                        actual=a[y,x].astype(float); actual[:3]*=actual[3]/255
                        assert np.array_equal(np.rint(web),expected)
                        worst_sample_png=max(worst_sample_png,int(np.abs(np.rint(actual)-expected).max()))
                else:
                    assert np.all(a[:,:,3] == 255)
                    assert tuple(a[0,0,:3]) == BACKGROUNDS[int(code[4])]
                    # Portable encoder smoke only. iOS uses ImageIO and must be tested there.
                    image = Image.fromarray(a).convert("RGB")
                    for quality in (85,70,55,40,30):
                        sink=io.BytesIO();image.save(sink,format="JPEG",quality=quality)
                        if len(sink.getvalue()) <= 36*1024: break
                    else: raise AssertionError(("portable JPEG size", code))
                    max_jpeg=max(max_jpeg,len(sink.getvalue()))
                    with Image.open(io.BytesIO(sink.getvalue())) as saved:
                        assert saved.format=="JPEG" and saved.size==(256,256)
                        jpeg_pixels=np.asarray(saved.convert("RGB"))
                    with Image.open(golden/"web-jpeg"/(code+".jpg")) as saved_web:
                        assert saved_web.format=="JPEG" and saved_web.size==(256,256)
                        web_jpeg=np.asarray(saved_web.convert("RGB"))
                    for x,y,_,rgb in samples[code]:
                        x,y=int(x),int(y)
                        expected=np.array([int(v) for v in rgb.split(",")])
                        assert np.array_equal(web_jpeg[y,x],expected)
                        worst_sample_jpeg=max(worst_sample_jpeg,int(np.abs(jpeg_pixels[y,x].astype(int)-expected).max()))
                    assert (golden/"web-jpeg"/(code+".jpg")).stat().st_size <= 36*1024
            report[mode]={"recipes":len(RECIPES),"worstPremultipliedMAE":worst_mae,
                          "worstPercentPixelsOver16":worst_pixels,"maxPortableJpeg":max_jpeg}
        for invalid in ("", "0000011", "80000110", "04000110", "00500110", "00030110", "00004110", "00000210", "00000112"):
            proc=subprocess.run([str(binary), str(raw), str(tmp/"preview"), "preview", invalid], capture_output=True)
            assert proc.returncode != 0 and b"invalid_chibi" in proc.stderr
    # A fallback is genuine only if it contains the exact real Web-rendered JPEG
    # for the identity, not the transparent source layer with a similar label.
    presets=json.loads((MOBILE/"src/profile/avatarPresets.json").read_text())
    assert [x["recipe"] for x in presets] == RECIPES[:4]
    for entry in presets:
        real=(golden/"web-jpeg"/(entry["recipe"]+".jpg")).read_bytes()
        saved=base64.b64decode(entry["image"],validate=True)
        assert entry["mime"]=="image/jpeg" and saved==real and len(saved)<=36*1024
        print("exact preset",entry["recipe"],len(saved),hashlib.sha256(saved).hexdigest())
    assert worst_sample_png <= 8 and worst_sample_jpeg <= 20
    print(json.dumps(report,indent=2))
    print("99 native XCTest golden sample values verified against actual Web; worst portable PNG/JPEG sample channel errors",worst_sample_png,worst_sample_jpeg)
    print("PASS: portable actual raster; 33 recipes × 2 comparisons, 9 invalid codes and four exact fallback bytes. Xcode resource references checked statically.")


if __name__ == "__main__":
    main()
