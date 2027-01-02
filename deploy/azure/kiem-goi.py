#!/usr/bin/env python3
"""Kiểm tra an toàn gói Gateway (.tar.gz) trước khi giải nén và liệt kê thay đổi migration.

Cách dùng:
    python3 -I kiem-goi.py <package.tar.gz> <current drizzle dir>
"""
from collections import deque
import os
import posixpath
import re
import sys
import tarfile

MAX_SYMLINK_HOPS = 40
RESERVED_ROOT_FILES = frozenset({".release.sha256"})
REQUIRED_FILES = ("apps/gateway/dist/index.js", "apps/gateway/dist/config.js")


def fail(msg):
    sys.stderr.write(f"!! Gói không hợp lệ: {msg}\n")
    sys.exit(1)


def sanitize_name(name):
    return re.sub(r"[^A-Za-z0-9._-]", "_", name)


def resolve_symlink(sym_norm, target, symlinks):
    """Giải đích symlink theo từng thành phần như realpath, bám theo mọi symlink trong gói."""
    parent = posixpath.dirname(sym_norm)
    cur_parts = [p for p in parent.split("/") if p and p != "."]
    remaining = deque(target.split("/"))
    hops = 0

    while remaining:
        comp = remaining.popleft()
        if not comp or comp == ".":
            continue
        if comp == "..":
            if not cur_parts:
                fail("chứa symlink trỏ ra ngoài thư mục gốc")
            cur_parts.pop()
            continue

        next_parts = cur_parts + [comp]
        candidate = "/".join(next_parts)
        if candidate in symlinks:
            hops += 1
            if hops > MAX_SYMLINK_HOPS:
                fail(f"chuỗi symlink quá sâu hoặc bị vòng lặp (vượt quá {MAX_SYMLINK_HOPS} bước)")
            next_target = symlinks[candidate]
            if not next_target or "\x00" in next_target:
                fail("đích symlink rỗng hoặc chứa ký tự NUL")
            if next_target.startswith("/"):
                fail("chứa symlink trỏ tới đường dẫn tuyệt đối")
            remaining.extendleft(reversed(next_target.split("/")))
            continue

        cur_parts = next_parts


def main():
    if len(sys.argv) != 3:
        sys.stderr.write("!! Dùng: python3 -I kiem-goi.py <package.tar.gz> <current drizzle dir>\n")
        sys.exit(2)

    pkg_path, cur_drizzle_dir = sys.argv[1], sys.argv[2]

    regular_files = set()
    symlinks = {}
    non_symlinks = set()
    entries = []

    try:
        with tarfile.open(pkg_path, mode="r:gz") as tf:
            for member in tf.getmembers():
                raw_name = member.name
                if not raw_name or "\x00" in raw_name:
                    fail("tên mục rỗng hoặc chứa ký tự NUL")
                if raw_name.startswith("/"):
                    fail("chứa đường dẫn tuyệt đối")
                parts = raw_name.split("/")
                if ".." in parts:
                    fail("chứa thành phần '..'")
                if member.mode & 0o7000:
                    fail("chứa bit quyền đặc biệt (setuid/setgid/sticky)")
                norm = posixpath.normpath(raw_name)
                if norm == ".." or norm.startswith("../") or norm.startswith("/"):
                    fail("đường dẫn thoát ra ngoài thư mục gốc")
                if norm in RESERVED_ROOT_FILES:
                    fail(f"chứa mục dành riêng {norm}")
                if not (member.isreg() or member.isdir() or member.issym()):
                    fail("chứa loại mục không được phép (chỉ cho phép tệp thường, thư mục, symlink)")
                if member.issym():
                    if norm == ".":
                        fail("thư mục gốc không được là symlink")
                    target = member.linkname
                    if not target or "\x00" in target:
                        fail("đích symlink rỗng hoặc chứa ký tự NUL")
                    if target.startswith("/"):
                        fail("chứa symlink trỏ tới đường dẫn tuyệt đối")
                    if norm in non_symlinks:
                        fail("mục trùng tên với symlink")
                    if norm in symlinks and symlinks[norm] != target:
                        fail("trùng tên symlink với đích khác nhau")
                    symlinks[norm] = target
                else:
                    if norm in symlinks:
                        fail("mục trùng tên với symlink")
                    non_symlinks.add(norm)
                    if member.isreg():
                        regular_files.add(norm)
                entries.append(norm)
    except (tarfile.TarError, OSError, EOFError):
        fail("không đọc được tệp tar.gz")

    for norm in entries:
        if norm == ".":
            continue
        parts = norm.split("/")
        for i in range(1, len(parts)):
            anc = "/".join(parts[:i])
            if anc in symlinks:
                fail("chứa mục nằm dưới một symlink")

    for norm, target in symlinks.items():
        resolve_symlink(norm, target, symlinks)

    for req in REQUIRED_FILES:
        if req not in regular_files:
            fail(f"thiếu tệp bắt buộc {req}")

    prefix = "apps/gateway/drizzle/"
    pkg_migrations = set()
    for norm in regular_files:
        if norm.startswith(prefix) and norm.endswith(".sql"):
            rest = norm[len(prefix):]
            if "/" not in rest:
                pkg_migrations.add(rest)

    cur_migrations = set()
    if cur_drizzle_dir and os.path.isdir(cur_drizzle_dir):
        for name in os.listdir(cur_drizzle_dir):
            if name.endswith(".sql"):
                full = os.path.join(cur_drizzle_dir, name)
                if os.path.isfile(full):
                    cur_migrations.add(name)

    added = sorted(pkg_migrations - cur_migrations)
    removed = sorted(cur_migrations - pkg_migrations)

    if added:
        print("Migration mới trong gói:")
        for name in added:
            print(f"  - {sanitize_name(name)}")
    else:
        print("Migration mới: không có migration mới")

    if removed:
        print("CẢNH BÁO: migration có ở bản đang chạy nhưng thiếu trong gói mới:")
        for name in removed:
            print(f"  - {sanitize_name(name)}")

    print("Lưu ý: quay lui mã (rollback) KHÔNG hoàn tác cơ sở dữ liệu (DB).")


if __name__ == "__main__":
    main()
