#!/usr/bin/env python3
"""Kiểm tra an toàn gói Gateway (.tar.gz) trước khi giải nén và liệt kê thay đổi migration.

Tùy chọn xuất thêm gói sạch được dựng lại hoàn toàn từ đối tượng TarInfo mới
(định dạng GNU_FORMAT) để chỉ một trình phân tích duy nhất quyết định nội dung giải nén.

Cách dùng:
    python3 -I kiem-goi.py <package.tar.gz> <current drizzle dir> [clean.tar.gz]
"""
from collections import deque
import os
import posixpath
import re
import sys
import tarfile

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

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


def build_clean_info(member, norm):
    """Tạo đối tượng TarInfo mới sạch, không sao chép pax header hay byte thô."""
    info = tarfile.TarInfo(norm)
    info.mode = member.mode & 0o777
    info.uid = 0
    info.gid = 0
    info.uname = ""
    info.gname = ""
    info.mtime = member.mtime
    if member.isdir():
        info.type = tarfile.DIRTYPE
        info.size = 0
    elif member.issym():
        info.type = tarfile.SYMTYPE
        info.linkname = member.linkname
        info.size = 0
    elif member.isreg():
        if member.size < 0:
            fail("kích thước tệp thường không hợp lệ")
        # Đưa mọi loại tệp thường (kể cả sparse) về REGTYPE thuần.
        info.type = tarfile.REGTYPE
        info.size = member.size
    else:
        fail("chứa loại mục không được phép (chỉ cho phép tệp thường, thư mục, symlink)")
    return info


def main():
    if len(sys.argv) not in (3, 4):
        sys.stderr.write(
            "!! Dùng: python3 -I kiem-goi.py <package.tar.gz> <current drizzle dir> [clean.tar.gz]\n"
        )
        sys.exit(2)

    pkg_path, cur_drizzle_dir = sys.argv[1], sys.argv[2]
    clean_path = sys.argv[3] if len(sys.argv) == 4 else None

    if clean_path is not None and os.path.abspath(clean_path) == os.path.abspath(pkg_path):
        fail("đường dẫn gói sạch không được trùng với gói đầu vào")

    regular_files = set()
    symlinks = {}
    non_symlinks = set()
    entries = []
    validated = []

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
                if norm == "." and not member.isdir():
                    fail("thư mục gốc phải là thư mục")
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
                validated.append((member, norm))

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

            # Chỉ ghi gói sạch SAU KHI toàn bộ kiểm tra đã đạt.
            if clean_path is not None:
                try:
                    with tarfile.open(clean_path, mode="w:gz", format=tarfile.GNU_FORMAT) as tf_out:
                        for member, norm in validated:
                            info = build_clean_info(member, norm)
                            if member.isreg():
                                src = tf.extractfile(member)
                                if src is None:
                                    raise tarfile.TarError("không đọc được nội dung tệp thường trong gói")
                                with src:
                                    tf_out.addfile(info, src)
                            else:
                                tf_out.addfile(info)
                except (tarfile.TarError, OSError, EOFError):
                    try:
                        os.unlink(clean_path)
                    except OSError:
                        pass
                    fail("không ghi được gói sạch")
    except (tarfile.TarError, OSError, EOFError):
        if clean_path is not None:
            try:
                os.unlink(clean_path)
            except OSError:
                pass
        fail("không đọc được tệp tar.gz")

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
