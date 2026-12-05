"""按课程原模板（首页封面保留）生成「PPT 兼容版」实验报告。

用法：
    python report/build_report_ppt.py <输出.docx>

设计：
- 直接加载 report/tmpl/original.docx，保留封面（前 15 段，含分页符）与页面/样式设定；
- 删除封面之后的模板正文与示例表格，再按 (kind, payload) 列表顺序写入新内容；
- kind：h1 / h2 / h3 / p / b(列表) / n(编号列表) / t(表格) / fig(图片) / slot(截图位) / code / pb(分页)。
"""
import os
import sys

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

sys.stdout.reconfigure(encoding="utf-8")

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, "assets")
TEMPLATE = os.path.join(HERE, "tmpl", "original.docx")

CN_BODY = "宋体"
CN_HEAD = "黑体"
EN = "Times New Roman"


# ---------- 基础排版 ----------
def set_run(run, size=12, bold=False, cn=CN_BODY, en=EN, color=None):
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.name = en
    rpr = run._element.get_or_add_rPr()
    fonts = rpr.find(qn("w:rFonts"))
    if fonts is None:
        fonts = OxmlElement("w:rFonts")
        rpr.append(fonts)
    fonts.set(qn("w:eastAsia"), cn)
    fonts.set(qn("w:ascii"), en)
    fonts.set(qn("w:hAnsi"), en)
    if color:
        run.font.color.rgb = RGBColor(*color)
    return run


def para(doc, text="", size=12, bold=False, cn=CN_BODY, align=None, space_after=4,
         space_before=0, indent_first=0, line=1.15, keep_next=False, color=None):
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.space_after = Pt(space_after)
    pf.space_before = Pt(space_before)
    pf.line_spacing = line
    if indent_first:
        pf.first_line_indent = Cm(indent_first)
    if align is not None:
        p.alignment = align
    if keep_next:
        pf.keep_with_next = True
    if text:
        # 行内标记：**粗体** 与 `代码`（后者去反引号并加粗）
        text = text.replace("`", "**")
        for i, chunk in enumerate(text.split("**")):
            if not chunk:
                continue
            set_run(p.add_run(chunk), size, bold or i % 2 == 1, cn, color=color)
    return p


def h1(doc, text):
    return para(doc, text, 14, True, CN_HEAD, space_before=12, space_after=6, keep_next=True)


def h2(doc, text):
    return para(doc, text, 12.5, True, CN_HEAD, space_before=8, space_after=4, keep_next=True)


def h3(doc, text):
    return para(doc, text, 12, True, CN_HEAD, space_before=6, space_after=3, keep_next=True)


def bullets(doc, items, numbered=False):
    for i, item in enumerate(items, 1):
        p = doc.add_paragraph()
        pf = p.paragraph_format
        pf.space_after = Pt(2)
        pf.line_spacing = 1.12
        pf.left_indent = Cm(0.75)
        pf.first_line_indent = Cm(-0.4)
        mark = f"{i}. " if numbered else "· "
        set_run(p.add_run(mark), 11.5)
        for k, chunk in enumerate(item.replace("`", "**").split("**")):
            if chunk:
                set_run(p.add_run(chunk), 11.5, k % 2 == 1)


def shade(cell, hex_color):
    tcpr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), hex_color)
    tcpr.append(shd)


def _ensure_table_grid(doc):
    """模板来自 .doc 转换，可能没有 Table Grid 样式：缺了就按最简网格手写边框。"""
    style_names = {s.name for s in doc.styles}
    return "Table Grid" if "Table Grid" in style_names else None


def _grid_borders(tbl):
    tblpr = tbl._tbl.tblPr
    borders = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        el = OxmlElement(f"w:{edge}")
        el.set(qn("w:val"), "single")
        el.set(qn("w:sz"), "4")
        el.set(qn("w:space"), "0")
        el.set(qn("w:color"), "9AA5B1")
        borders.append(el)
    tblpr.append(borders)


def table(doc, caption, header, rows, widths, size=10.5, header_fill="E8EEF7"):
    if caption:
        cap = para(doc, caption, 10.5, True, CN_BODY, ND_CENTER, space_before=4, space_after=3, keep_next=True)
        cap.paragraph_format.keep_together = True
    t = doc.add_table(rows=1, cols=len(header))
    grid_name = _ensure_table_grid(doc)
    if grid_name:
        t.style = grid_name
    else:
        _grid_borders(t)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = False
    # 固定列宽布局：只设 cell.width 在 Word 里会失效
    tblpr = t._tbl.tblPr
    layout = OxmlElement("w:tblLayout")
    layout.set(qn("w:type"), "fixed")
    tblpr.append(layout)
    # 固定布局必须同时写 tblGrid 与 tblW，否则 Word 按等宽渲染
    tblpr_w = OxmlElement("w:tblW")
    tblpr_w.set(qn("w:type"), "dxa")
    tblpr_w.set(qn("w:w"), str(int(sum(widths) * 567)))
    tblpr.append(tblpr_w)
    for i, col in enumerate(t._tbl.tblGrid.gridCol_lst):
        col.set(qn("w:w"), str(int(widths[i] * 567)))

    hdr = t.rows[0]
    for i, text in enumerate(header):
        cell = hdr.cells[i]
        cell.width = Cm(widths[i])
        shade(cell, header_fill)
        p = cell.paragraphs[0]
        p.alignment = ND_CENTER
        p.paragraph_format.space_after = Pt(1)
        set_run(p.add_run(text), size, True, CN_HEAD)
    trpr = hdr._tr.get_or_add_trPr()
    th = OxmlElement("w:tblHeader")
    th.set(qn("w:val"), "true")
    trpr.append(th)
    for row in rows:
        r = t.add_row()
        rpr = r._tr.get_or_add_trPr()
        rpr.append(OxmlElement("w:cantSplit"))
        for i, text in enumerate(row):
            cell = r.cells[i]
            cell.width = Cm(widths[i])
            p = cell.paragraphs[0]
            p.paragraph_format.space_after = Pt(1)
            p.paragraph_format.line_spacing = 1.05
            if i > 0 and len(str(text)) <= 14:
                p.alignment = ND_CENTER
            set_run(p.add_run(str(text)), size)
    para(doc, "", 6, space_after=2)
    return t


def figure(doc, name, caption, width=14.4):
    path = os.path.join(ASSETS, name)
    p = doc.add_paragraph()
    p.alignment = ND_CENTER
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(2)
    p.add_run().add_picture(path, width=Cm(width))
    p.paragraph_format.keep_with_next = True
    cap = para(doc, caption, 10.5, False, CN_BODY, ND_CENTER, space_after=8)
    cap.paragraph_format.keep_together = True


def slot(doc, caption, note, height_cm=4.8):
    """答辩前粘图的占位框：1×1 表格，固定行高、浅灰底。"""
    cap = para(doc, caption, 10.5, True, CN_BODY, ND_LEFT, space_before=4, space_after=2, keep_next=True)
    cap.paragraph_format.keep_together = True
    t = doc.add_table(rows=1, cols=1)
    grid_name = _ensure_table_grid(doc)
    if grid_name:
        t.style = grid_name
    else:
        _grid_borders(t)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    cell = t.rows[0].cells[0]
    cell.width = Cm(14.6)
    shade(cell, "F4F6F8")
    trpr = t.rows[0]._tr.get_or_add_trPr()
    h = OxmlElement("w:trHeight")
    h.set(qn("w:val"), str(int(height_cm * 567)))
    h.set(qn("w:hRule"), "atLeast")
    trpr.append(h)
    p = cell.paragraphs[0]
    p.alignment = ND_CENTER
    set_run(p.add_run(f"【在此插入截图，宽度 14.6 cm】"), 9.5, False, CN_BODY, color=(130, 138, 150))
    note_p = para(doc, "要点：" + note, 10, False, CN_BODY, space_before=2, space_after=8)
    note_p.paragraph_format.left_indent = Cm(0.4)


def code(doc, text, size=9):
    for line in text.rstrip("\n").split("\n"):
        p = doc.add_paragraph()
        pf = p.paragraph_format
        pf.space_after = Pt(0)
        pf.space_before = Pt(0)
        pf.line_spacing = 1.05
        pf.left_indent = Cm(0.3)
        set_run(p.add_run(line if line else " "), size, False, CN_BODY, en="Consolas")
        shade_p(p, "F4F6F8")
    para(doc, "", 4, space_after=4)


def shade_p(p, hex_color):
    ppr = p._p.get_or_add_pPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), hex_color)
    ppr.append(shd)


def page_break(doc):
    from docx.enum.text import WD_BREAK
    doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)


ND_LEFT = WD_ALIGN_PARAGRAPH.LEFT
ND_CENTER = WD_ALIGN_PARAGRAPH.CENTER


def strip_after_cover(doc):
    """保留封面（前 15 段，第 15 段含分页符），删掉其后的模板正文与示例表格。"""
    paras = doc.paragraphs
    keep = 15
    for p in paras[keep:]:
        p._element.getparent().remove(p._element)
    for t in list(doc.tables):
        t._tbl.getparent().remove(t._tbl)
    doc.paragraphs[keep - 1]._p.addnext(_fresh_paragraph(doc))


def _fresh_paragraph(doc):
    p = doc.add_paragraph()
    el = p._p
    el.getparent().remove(el)
    return el


def render(blocks, out_path):
    doc = Document(TEMPLATE)
    strip_after_cover(doc)
    for kind, payload in blocks:
        if kind == "h1":
            h1(doc, payload)
        elif kind == "h2":
            h2(doc, payload)
        elif kind == "h3":
            h3(doc, payload)
        elif kind == "p":
            para(doc, payload, 12, indent_first=0.74)
        elif kind == "b":
            bullets(doc, payload)
        elif kind == "n":
            bullets(doc, payload, numbered=True)
        elif kind == "t":
            caption, header, rows, widths = payload
            table(doc, caption, header, rows, widths)
        elif kind == "fig":
            name, caption, width = payload
            figure(doc, name, caption, width)
        elif kind == "slot":
            caption, note = payload
            slot(doc, caption, note)
        elif kind == "code":
            code(doc, payload)
        elif kind == "pb":
            page_break(doc)
        else:
            raise ValueError(kind)
    # 页脚页码
    footer = doc.sections[0].footer
    fp = footer.paragraphs[0]
    fp.alignment = ND_CENTER
    run = fp.add_run()
    fld = OxmlElement("w:fldSimple")
    fld.set(qn("w:instr"), "PAGE")
    run._element.addnext(fld)
    doc.save(out_path)
    print("written:", out_path, "paragraphs:", len(doc.paragraphs), "tables:", len(doc.tables))


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "报道-PPT版.docx")
    import content_ppt as C
    render(C.BLOCKS, out)
