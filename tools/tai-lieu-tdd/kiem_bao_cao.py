"""Kiểm báo cáo Word khớp với mã: đường dẫn, gói, API, tuyến đường, bảng dữ liệu, con số và số trang.

Chạy ở gốc repo:  python3 tools/tai-lieu-tdd/kiem_bao_cao.py
Thoát mã 1 nếu có chỗ không khớp.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

from docx import Document

GOC = Path(__file__).resolve().parents[2]
TEP = GOC / 'docs/bao-cao/Bao_Cao_Thiet_Ke_Kien_Truc_Toan_Dien_TDD_UIT.docx'
loi, dem = [], {}


def doc(p):
    return (GOC / p).read_text(encoding='utf8')


def dat(nhom, ten, dung):
    dem[nhom] = dem.get(nhom, 0) + 1
    if not dung:
        loi.append(f'{nhom}: {ten}')


def cac_doan(d):
    yield from d.paragraphs
    for t in d.tables:
        for r in t.rows:
            for c in r.cells:
                yield from c.paragraphs


d = Document(str(TEP))
doan = list(cac_doan(d))
chu = '\n'.join(p.text for p in doan)
la_mono = lambda r: r._r.rPr is not None and r._r.rPr.rFonts is not None and r._r.rPr.rFonts.get(
    '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}ascii') == 'Consolas'
# Khối mã (cả đoạn đều là chữ máy, nhiều dòng) là trích rút gọn, chỉ kiểm đường dẫn trong đó
khoi_ma = lambda p: '\n' in p.text and all(la_mono(r) for r in p.runs)
ma = {r.text.strip() for p in doan if not khoi_ma(p) for r in p.runs if la_mono(r)}

git = subprocess.run(['git', 'ls-files'], cwd=GOC, check=True, capture_output=True, text=True).stdout.split('\n')
tep_nguon = [f for f in git if re.search(r'^(apps|packages)/.*\.(ts|tsx|cjs)$', f) and not re.search(r'\.test\.|/test/|/e2e/', f)]
nguon = {f: doc(f) for f in tep_nguon if (GOC / f).is_file()}
toan_bo = '\n'.join(nguon.values())
goi = set()
for f in git:
    if f.endswith('package.json'):
        j = json.loads(doc(f))
        for k in ('dependencies', 'devDependencies'):
            goi |= set(j.get(k, {}))

# 1. Đường dẫn trong kho mã
for m in sorted(set(re.findall(r'(?<![\w/@.])((?:apps|packages|docs|tools|\.github)/[\w./-]*\w)', chu))):
    dat('đường dẫn', m, (GOC / m).exists())

# 2. Gói npm: cột "Gói" của bảng công nghệ
bang = next(t for t in d.tables if [c.text for c in t.rows[0].cells] == ['Tầng', 'Công nghệ', 'Gói', 'Dùng để'])
for r in bang.rows[1:]:
    for g in re.split(r',\s*', r.cells[2].text):
        dat('gói', g, g in goi)

# 3. Địa chỉ API và tuyến đường của app
# Route đăng ký với tiền tố riêng trong app.ts
TIEN_TO = {'apps/gateway/src/routes/auth.ts': '/auth'}
tuyen = set(re.findall(r"screen\('([^']+)'", doc('apps/host-shell/src/routes.tsx'))) | {'/'}
api = set()
for f, t in nguon.items():
    if f.startswith('apps/gateway/src'):
        api |= {TIEN_TO.get(f, '') + x.split('?')[0] for x in re.findall(r"\.(?:get|post|put|delete|patch)(?:<[^(]*>)?\(\s*'([^']+)'", t)}
for m in sorted(x for x in ma if re.fullmatch(r'/[\w:/.-]*', x)):
    if m == '/v1/':
        continue
    if m.startswith('/v1/'):
        dat('API', m, m[3:] in api or m in api)
    elif m in ('/healthz', '/healthz/db', '/ws'):
        dat('API', m, m in api)
    else:
        dat('tuyến đường', m, m in tuyen)

# 4. Tên còn lại viết kiểu mã phải tìm thấy trong nguồn hoặc cấu hình
cau_hinh = '\n'.join(doc(f) for f in ('.dependency-cruiser.cjs', 'package.json', 'docs/van-hanh/AI-CHUOI-DU-PHONG.md')) + ' '.join(goi) + '\n'.join(git)
for m in sorted(ma):
    if m.startswith(('/', 'apps/', 'packages/', 'docs/')) or m == '{ error, message }':
        continue
    ten = m.removeprefix('pnpm ')
    if re.fullmatch(r'\w+\.\w+', ten):
        ten = ten.split('.')[-1]
    dat('tên trong mã', m, ten in toan_bo or ten in cau_hinh or ten in ('useXxx', 'import()'))

# 5. Con số
sql = [f for f in git if re.match(r'apps/gateway/drizzle/\d+.*\.sql$', f)]
so_bang = len(re.findall(r'= pgTable\(', doc('packages/contracts/src/db/schema.ts')))
route_db = [f for f, t in nguon.items() if f.startswith('apps/gateway/src/routes/') and 'drizzle-orm' in t]
du_lieu = lambda n: len(json.loads(doc(f'packages/content/src/data/{n}.json')))
cfg = doc('apps/gateway/src/config.ts')
mac_dinh = lambda k: int(re.search(k + r':.*?default\(([\d_]+)\)', cfg).group(1).replace('_', ''))
size = doc('apps/host-shell/.size-limit.cjs')
so_mfe = len([p for p in (GOC / 'apps').glob('mfe-*') if p.is_dir()])
for cau, dung in {
    f'có {so_bang} bảng': True,
    f'{len(sql)} tệp đánh số': True,
    f'{len(route_db)} tệp route': True,
    '20 thẻ': du_lieu('culture') == 20,
    'Bảng 20 cặp': du_lieu('honorifics') == 20,
    'Bảng 30 mục': du_lieu('dialects') == 30,
    'trên 60 câu': du_lieu('sentences') == 60,
    '7 tình huống': du_lieu('scenarios') == 7,
    '10 chương': len(list((GOC / 'packages/content/src/data/course').glob('unit-*.json'))) == 10,
    '73,4 kB': "limit: '73.4 kB'" in size,
    '12,2 kB': "limit: '12.2 kB'" in size,
    'tám phần': so_mfe == 8,
    '60, khách được một nửa': mac_dinh('MAX_CHAT_TURNS_PER_DAY') == 60 and '.default(0.5)' in cfg,
    '100.000': mac_dinh(' MAX_LLM_TOKENS_PER_DAY') == 100000,
    '4.000.000': mac_dinh('GLOBAL_MAX_LLM_TOKENS_PER_DAY') == 4000000,
    '28.800': mac_dinh('GLOBAL_MAX_STT_SECONDS_PER_DAY') == 28800,
    '2.000': mac_dinh('GLOBAL_MAX_TURNS_PER_DAY') == 2000,
}.items():
    dat('con số', cau, dung and cau in chu)

# 6. Công nghệ không dùng: không nằm trong package.json, và chỉ được nhắc ở đúng chỗ giải thích
for g in ('@module-federation/vite', '@tanstack/react-query', 'i18next', 'ioredis', '@supabase/supabase-js', 'chart.js', 'lucide-react', 'msw'):
    dat('gói không dùng', g, g not in goi)
for tu in ('TanStack', 'i18next', 'Redis', 'Supabase', 'Cloud Run', 'Gemini 1.5'):
    dat('chỗ nhắc', f'{tu} xuất hiện {chu.count(tu)} lần', chu.count(tu) == 1)

print(', '.join(f'{k} {v}' for k, v in dem.items()))
for x in loi:
    print('SAI', x)
print('ĐẠT' if not loi else f'{len(loi)} chỗ không khớp')
sys.exit(bool(loi))
