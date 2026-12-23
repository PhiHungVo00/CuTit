"""Khung dựng tệp Word cho báo cáo: tiêu đề, bảng, khối mã, ô ghi chú, hình, mục lục.

Chữ viết theo cú pháp nhỏ: **đậm**, `đường dẫn hoặc tên trong mã`, [chữ](https://liên-kết).
"""
import re

from docx import Document
from docx.enum.section import WD_ORIENT
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.opc.constants import RELATIONSHIP_TYPE
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

NAVY, INK, GREY = '1E3A8A', '1E293B', '475569'
MONO = 'Consolas'
RONG_CM = 17.0
INLINE = re.compile(r'(\*\*.+?\*\*|`[^`]+`|\[[^\]]+\]\(https?://[^)]+\))')


def _mau(run, hex_):
    run.font.color.rgb = RGBColor.from_string(hex_)


def _phong(run_or_style, ten):
    rpr = run_or_style.element.get_or_add_rPr()
    fonts = rpr.find(qn('w:rFonts'))
    if fonts is None:
        fonts = OxmlElement('w:rFonts')
        rpr.insert(0, fonts)
    for k in list(fonts.attrib):
        del fonts.attrib[k]
    for k in ('ascii', 'hAnsi', 'cs', 'eastAsia'):
        fonts.set(qn(f'w:{k}'), ten)


def _nen(phan_tu_pr, hex_):
    shd = OxmlElement('w:shd')
    shd.set(qn('w:val'), 'clear')
    shd.set(qn('w:color'), 'auto')
    shd.set(qn('w:fill'), hex_)
    phan_tu_pr.append(shd)


def _truong(doan, lenh, chu=''):
    """Chèn một trường Word (PAGE, PAGEREF...) kèm chữ hiện sẵn."""
    for loai in ('begin', None, 'separate', 'text', 'end'):
        r = doan.add_run()
        if loai is None:
            t = OxmlElement('w:instrText')
            t.set(qn('xml:space'), 'preserve')
            t.text = lenh
            r._r.append(t)
        elif loai == 'text':
            r.text = chu
        else:
            c = OxmlElement('w:fldChar')
            c.set(qn('w:fldCharType'), loai)
            r._r.append(c)


class BaoCao:
    def __init__(self, tieu_de, trang_muc=None):
        self.d = Document()
        self.trang_muc = trang_muc or {}
        self.muc = []
        self.d.core_properties.title = tieu_de
        self.d.core_properties.author = 'Nhóm Bé Cu Tít'
        self.d.core_properties.language = 'vi-VN'
        s = self.d.sections[0]
        s.orientation = WD_ORIENT.PORTRAIT
        s.page_width, s.page_height = Cm(21), Cm(29.7)
        s.left_margin = s.right_margin = s.top_margin = s.bottom_margin = Cm(2)
        self._kieu()

    def _kieu(self):
        st = self.d.styles
        n = st['Normal']
        n.font.size = Pt(11)
        n.font.color.rgb = RGBColor.from_string(INK)
        _phong(n, 'Arial')
        n.paragraph_format.space_after = Pt(6)
        n.paragraph_format.line_spacing = 1.15
        for ten, co, truoc, sau in (('Heading 1', 17, 0, 8), ('Heading 2', 13.5, 14, 5), ('Heading 3', 11.5, 10, 3)):
            h = st[ten]
            h.font.size, h.font.bold = Pt(co), True
            h.font.color.rgb = RGBColor.from_string(NAVY)
            _phong(h, 'Arial')
            h.paragraph_format.space_before, h.paragraph_format.space_after = Pt(truoc), Pt(sau)
            h.paragraph_format.keep_with_next = True
        for ten in ('List Bullet', 'List Number'):
            st[ten].paragraph_format.space_after = Pt(4)
        c = st['Caption']
        c.font.size, c.font.bold, c.font.italic = Pt(9.5), False, True
        c.font.color.rgb = RGBColor.from_string(GREY)
        _phong(c, 'Arial')

    # ---- chữ ----
    def chu(self, doan, text, co=None, mau=None, dam=None):
        for phan in INLINE.split(text):
            if not phan:
                continue
            if phan.startswith('**'):
                r = doan.add_run(phan[2:-2])
                r.bold = True
            elif phan.startswith('`'):
                r = doan.add_run(phan[1:-1])
                _phong(r, MONO)
                r.font.size = Pt((co or 11) - 1)
            elif phan.startswith('['):
                ten, url = re.match(r'\[(.+?)\]\((.+)\)', phan).groups()
                self._lien_ket(doan, ten, url, co)
                continue
            else:
                r = doan.add_run(phan)
            if co and not phan.startswith('`'):
                r.font.size = Pt(co)
            if mau:
                _mau(r, mau)
            if dam:
                r.bold = True
        return doan

    def _lien_ket(self, doan, ten, url, co):
        rid = doan.part.relate_to(url, RELATIONSHIP_TYPE.HYPERLINK, is_external=True)
        h = OxmlElement('w:hyperlink')
        h.set(qn('r:id'), rid)
        r = doan.add_run(ten)
        _mau(r, '1D4ED8')
        r.underline = True
        if co:
            r.font.size = Pt(co)
        h.append(r._r)
        doan._p.append(h)

    def doan(self, text):
        return self.chu(self.d.add_paragraph(), text)

    def y(self, *dong):
        for t in dong:
            self.chu(self.d.add_paragraph(style='List Bullet'), t)

    def buoc(self, *dong):
        """Danh sách đánh số, mỗi lần gọi đếm lại từ 1."""
        num = self.d.part.numbering_part.element
        goc = self.d.styles['List Number'].element.pPr.numPr.numId.val
        abs_id = next(x for x in num.findall(qn('w:num')) if x.numId == goc).abstractNumId.val
        moi = num.add_num(abs_id)
        moi.add_lvlOverride(0).add_startOverride(1)
        for t in dong:
            p = self.d.add_paragraph(style='List Number')
            ppr = p._p.get_or_add_pPr().get_or_add_numPr()
            ppr.get_or_add_ilvl().val = 0
            ppr.get_or_add_numId().val = moi.numId
            self.chu(p, t)

    def h1(self, text, trang_moi=True):
        p = self.d.add_heading(text, 1)
        p.paragraph_format.page_break_before = trang_moi
        if not trang_moi:
            p.paragraph_format.space_before = Pt(22)
        ten = f'muc{len(self.muc) + 1}'
        b, e = OxmlElement('w:bookmarkStart'), OxmlElement('w:bookmarkEnd')
        for x in (b, e):
            x.set(qn('w:id'), str(len(self.muc) + 1))
        b.set(qn('w:name'), ten)
        p._p.insert(1, b)
        p._p.append(e)
        self.muc.append((ten, text))

    def h2(self, text):
        self.d.add_heading(text, 2)

    def h3(self, text):
        self.d.add_heading(text, 3)

    # ---- khối ----
    def bang(self, dau, dong, rong, co=9.5):
        tong = sum(rong)
        cm = [RONG_CM * r / tong for r in rong]
        t = self.d.add_table(rows=1, cols=len(dau))
        t.alignment = WD_TABLE_ALIGNMENT.CENTER
        t.autofit = False
        tblpr = t._tbl.tblPr
        vien = OxmlElement('w:tblBorders')
        for canh in ('top', 'left', 'bottom', 'right', 'insideH', 'insideV'):
            b = OxmlElement(f'w:{canh}')
            for k, v in (('val', 'single'), ('sz', '4'), ('space', '0'), ('color', 'CBD5E1')):
                b.set(qn(f'w:{k}'), v)
            vien.append(b)
        tblpr.append(vien)
        le = OxmlElement('w:tblCellMar')
        for canh, w in (('top', 60), ('left', 90), ('bottom', 60), ('right', 90)):
            m = OxmlElement(f'w:{canh}')
            m.set(qn('w:w'), str(w))
            m.set(qn('w:type'), 'dxa')
            le.append(m)
        tblpr.append(le)
        # Lược đồ OOXML bắt buộc đúng thứ tự phần tử
        thu_tu = ['tblStyle', 'tblW', 'jc', 'tblBorders', 'tblLayout', 'tblCellMar', 'tblLook']
        for x in sorted(tblpr, key=lambda x: thu_tu.index(x.tag.split('}')[1])):
            tblpr.append(x)
        for i, col in enumerate(t.columns):
            col.width = Cm(cm[i])
        for i, x in enumerate(dau):
            o = t.rows[0].cells[i]
            _nen(o._tc.get_or_add_tcPr(), NAVY)
            self.chu(o.paragraphs[0], x, co, 'FFFFFF', True)
        trpr = t.rows[0]._tr.get_or_add_trPr()
        trpr.append(OxmlElement('w:tblHeader'))
        for k, hang in enumerate(dong):
            assert len(hang) == len(dau), hang
            r = t.add_row()
            r._tr.get_or_add_trPr().append(OxmlElement('w:cantSplit'))
            for i, x in enumerate(hang):
                if k % 2:
                    _nen(r.cells[i]._tc.get_or_add_tcPr(), 'F1F5F9')
                self.chu(r.cells[i].paragraphs[0], x, co)
        for hang in t.rows:
            for i, o in enumerate(hang.cells):
                o.width = Cm(cm[i])
                for p in o.paragraphs:
                    p.paragraph_format.space_after = Pt(0)
                    p.paragraph_format.line_spacing = 1.05
        self._dem()

    def _dem(self):
        p = self.d.add_paragraph()
        p.paragraph_format.space_after = Pt(4)
        p.paragraph_format.line_spacing = Pt(6)

    def ma(self, text):
        dong = text.strip('\n').split('\n')
        p = self.d.add_paragraph()
        ppr = p._p.get_or_add_pPr()
        vien = OxmlElement('w:pBdr')
        for canh in ('top', 'left', 'bottom', 'right'):
            b = OxmlElement(f'w:{canh}')
            for k, v in (('val', 'single'), ('sz', '4'), ('space', '5'), ('color', '0F172A')):
                b.set(qn(f'w:{k}'), v)
            vien.append(b)
        ppr.append(vien)
        _nen(ppr, '0F172A')
        p.paragraph_format.keep_together = True
        p.paragraph_format.line_spacing = 1.0
        p.paragraph_format.left_indent = p.paragraph_format.right_indent = Cm(0.2)
        p.paragraph_format.space_before = Pt(8)
        p.paragraph_format.space_after = Pt(14)
        for i, d in enumerate(dong):
            r = p.add_run(d)
            if i < len(dong) - 1:
                r.add_break()
            _phong(r, MONO)
            r.font.size = Pt(8.5)
            _mau(r, 'E2E8F0')

    def ghi_chu(self, tieu_de, text, nen='EFF6FF', canh=NAVY):
        p = self.d.add_paragraph()
        ppr = p._p.get_or_add_pPr()
        bd = OxmlElement('w:pBdr')
        b = OxmlElement('w:left')
        for k, v in (('val', 'single'), ('sz', '24'), ('space', '8'), ('color', canh)):
            b.set(qn(f'w:{k}'), v)
        bd.append(b)
        ppr.append(bd)
        _nen(ppr, nen)
        p.paragraph_format.left_indent = Cm(0.4)
        p.paragraph_format.space_before = Pt(4)
        p.paragraph_format.space_after = Pt(10)
        p.paragraph_format.keep_together = True
        r = p.add_run(tieu_de + ' ')
        r.bold = True
        _mau(r, canh)
        self.chu(p, text)

    def hinh(self, tep, chu_thich, mo_ta, rong=RONG_CM):
        self.hinh_nhieu([(tep, mo_ta)], chu_thich, rong)

    def hinh_nhieu(self, ds, chu_thich, rong_moi):
        """Đặt các ảnh trên một hàng bằng bảng không viền, để Word và LibreOffice không tự xuống dòng."""
        t = self.d.add_table(rows=1, cols=len(ds))
        t.alignment = WD_TABLE_ALIGNMENT.CENTER
        t.autofit = False
        for o, (tep, mo_ta) in zip(t.rows[0].cells, ds):
            o.width = Cm(RONG_CM / len(ds))
            p = o.paragraphs[0]
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.keep_with_next = True
            p.paragraph_format.space_after = Pt(4)
            anh = p.add_run().add_picture(str(tep), width=Cm(min(rong_moi, RONG_CM / len(ds) - 0.4)))
            for canh in 'TBLR':  # thiếu thì LibreOffice tự thêm lề 0,3 cm
                anh._inline.set(f'dist{canh}', '0')
            anh._inline.docPr.set('descr', mo_ta)
        c = self.d.add_paragraph(chu_thich, style='Caption')
        c.alignment = WD_ALIGN_PARAGRAPH.CENTER
        c.paragraph_format.space_after = Pt(10)

    # ---- mục lục, chân trang ----
    def muc_luc(self, ten_muc):
        """Mục lục có liên kết. Số trang lấy từ lần dựng trước, trong Word bấm Ctrl+A rồi F9 để tính lại."""
        for i, ten in enumerate(ten_muc, 1):
            p = self.d.add_paragraph()
            p.paragraph_format.space_after = Pt(5)
            p.paragraph_format.tab_stops.add_tab_stop(Cm(RONG_CM), alignment=2, leader=1)
            h = OxmlElement('w:hyperlink')
            h.set(qn('w:anchor'), f'muc{i}')
            r = p.add_run(ten)
            h.append(r._r)
            p._p.append(h)
            p.add_run('\t')
            _truong(p, f'PAGEREF muc{i} \\h', str(self.trang_muc.get(ten, '')))

    def chan_trang(self, text):
        s = self.d.sections[0]
        s.different_first_page_header_footer = True
        p = s.footer.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.add_run(text + ' · Trang ')
        _truong(p, 'PAGE', '1')
        for r in p.runs:
            r.font.size = Pt(9)
            _mau(r, GREY)

    def luu(self, duong_dan):
        self.d.settings.element.find(qn('w:zoom')).set(qn('w:percent'), '100')
        self.d.save(str(duong_dan))
