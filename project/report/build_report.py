"""生成《计算机图形综合实验报告》（题目自选）——VIEW 三维场景实时渲染。

用法：
    python report/build_report.py "C:/Users/叶凯乐/Desktop/Tempwork/计算机图形综合实验报告（题目自选）.docx"
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

BASE = Path(__file__).resolve().parent
ASSETS = BASE / "assets"
PARAMS = json.loads((BASE / "params.json").read_text(encoding="utf-8"))

CN_BODY = "宋体"
CN_HEAD = "黑体"
EN_FONT = "Times New Roman"
INK = RGBColor(0x1F, 0x24, 0x2B)
MUTED = RGBColor(0x55, 0x5F, 0x6B)


# ---------- 基础排版工具 ----------

def set_run_font(run, size=12, bold=False, cn=CN_BODY, en=EN_FONT, color=None):
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.name = en
    if color is not None:
        run.font.color.rgb = color
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.append(rfonts)
    rfonts.set(qn("w:ascii"), en)
    rfonts.set(qn("w:hAnsi"), en)
    rfonts.set(qn("w:eastAsia"), cn)


def body(doc, text: str, indent=True, size=12, space_after=6, bold_lead: str | None = None):
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.line_spacing_rule = WD_LINE_SPACING.ONE_POINT_FIVE
    pf.space_after = Pt(space_after)
    pf.space_before = Pt(0)
    if indent:
        pf.first_line_indent = Pt(size * 2)
    if bold_lead:
        r = p.add_run(bold_lead)
        set_run_font(r, size, True)
    r = p.add_run(text)
    set_run_font(r, size)
    return p


def bullet(doc, text: str, size=11.5):
    p = doc.add_paragraph(style="List Bullet")
    pf = p.paragraph_format
    pf.line_spacing_rule = WD_LINE_SPACING.ONE_POINT_FIVE
    pf.space_after = Pt(3)
    r = p.add_run(text)
    set_run_font(r, size)
    return p


def heading(doc, text: str, level: int = 1):
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.space_before = Pt(16 if level == 1 else 10)
    pf.space_after = Pt(8 if level == 1 else 5)
    pf.keep_with_next = True
    pf.line_spacing_rule = WD_LINE_SPACING.SINGLE
    r = p.add_run(text)
    sizes = {1: 16, 2: 13.5, 3: 12}
    set_run_font(r, sizes.get(level, 12), True, cn=CN_HEAD, color=INK)
    # 让 Word 大纲级别正确，便于导航窗格与自动目录
    ppr = p._element.get_or_add_pPr()
    outline = OxmlElement("w:outlineLvl")
    outline.set(qn("w:val"), str(level - 1))
    ppr.append(outline)
    return p


def caption(doc, text: str, size=10.5):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(2)
    p.paragraph_format.space_after = Pt(10)
    r = p.add_run(text)
    set_run_font(r, size, color=MUTED)


def shade(cell, hex_color: str):
    tcpr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), hex_color)
    tcpr.append(shd)


def add_table(doc, headers, rows, widths=None, size=10, caption_text=None, header_fill="DCE6F1"):
    if caption_text:
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
        p.paragraph_format.space_before = Pt(8)
        p.paragraph_format.space_after = Pt(3)
        p.paragraph_format.keep_with_next = True
        r = p.add_run(caption_text)
        set_run_font(r, 10.5, True, cn=CN_HEAD)

    table = doc.add_table(rows=1, cols=len(headers))
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = True

    hdr = table.rows[0].cells
    for i, text in enumerate(headers):
        hdr[i].text = ""
        p = hdr[i].paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_after = Pt(2)
        p.paragraph_format.space_before = Pt(2)
        r = p.add_run(str(text))
        set_run_font(r, size, True, cn=CN_HEAD)
        shade(hdr[i], header_fill)

    for row in rows:
        tr = table.add_row()
        trpr = tr._tr.get_or_add_trPr()
        cant = OxmlElement("w:cantSplit")
        trpr.append(cant)
        cells = tr.cells
        for i, text in enumerate(row):
            cells[i].text = ""
            p = cells[i].paragraphs[0]
            p.paragraph_format.space_after = Pt(2)
            p.paragraph_format.space_before = Pt(2)
            p.alignment = WD_ALIGN_PARAGRAPH.LEFT if i == 0 else WD_ALIGN_PARAGRAPH.LEFT
            r = p.add_run(str(text))
            set_run_font(r, size)

        # 表头跨页重复
    trpr = table.rows[0]._tr.get_or_add_trPr()
    tbl_header = OxmlElement("w:tblHeader")
    tbl_header.set(qn("w:val"), "true")
    trpr.append(tbl_header)

    if widths:
        for i, w in enumerate(widths):
            for row in table.rows:
                row.cells[i].width = Cm(w)

    doc.add_paragraph().paragraph_format.space_after = Pt(4)
    return table


def figure(doc, filename: str, width_cm=15.6):
    path = ASSETS / filename
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(6)
    p.paragraph_format.space_after = Pt(2)
    p.add_run().add_picture(str(path), width=Cm(width_cm))


def add_page_number_footer(section):
    footer = section.footer
    p = footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = p.add_run()
    set_run_font(run, 9, color=MUTED)
    fld_begin = OxmlElement("w:fldChar")
    fld_begin.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = "PAGE"
    fld_end = OxmlElement("w:fldChar")
    fld_end.set(qn("w:fldCharType"), "end")
    run._r.append(fld_begin)
    run._r.append(instr)
    run._r.append(fld_end)


def setup_document() -> Document:
    doc = Document()

    section = doc.sections[0]
    section.page_width = Cm(21)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(2.54)
    section.bottom_margin = Cm(2.54)
    section.left_margin = Cm(2.8)
    section.right_margin = Cm(2.6)
    add_page_number_footer(section)

    normal = doc.styles["Normal"]
    normal.font.name = EN_FONT
    normal.font.size = Pt(12)
    rpr = normal.element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.append(rfonts)
    rfonts.set(qn("w:ascii"), EN_FONT)
    rfonts.set(qn("w:hAnsi"), EN_FONT)
    rfonts.set(qn("w:eastAsia"), CN_BODY)
    return doc


def new_page(doc):
    doc.add_page_break()


# ---------- 正文 ----------

def cover(doc):
    for _ in range(3):
        doc.add_paragraph()

    for text, size in [("计算机图形综合实验（题目自选）", 16)]:
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        r = p.add_run(text)
        set_run_font(r, size, True, cn=CN_HEAD, color=MUTED)

    doc.add_paragraph()
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run("VIEW")
    set_run_font(r, 44, True, cn=CN_HEAD, en="Georgia", color=INK)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run("三维场景实时渲染")
    set_run_font(r, 26, True, cn=CN_HEAD)

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(10)
    r = p.add_run("React 19 + TypeScript + Vite + Three.js + React-Three-Fiber 的四场景实时渲染实践")
    set_run_font(r, 11.5, color=MUTED)

    for _ in range(6):
        doc.add_paragraph()

    info = [
        ("课程名称", "计算机图形综合实验"),
        ("项目形式", "个人项目（独立开发，AI 辅助实现与文档）"),
        ("技术栈", "React 19 / TypeScript / Vite 8 / Three.js 0.187 / R3F 9"),
        ("姓名", "叶凯乐"),
        ("学号", "________________"),
        ("完成日期", "2026 年 12 月"),
    ]
    for key, value in info:
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_after = Pt(4)
        r = p.add_run(f"{key}：")
        set_run_font(r, 12, True, cn=CN_HEAD)
        r2 = p.add_run(value)
        set_run_font(r2, 12)

    new_page(doc)


def abstract(doc):
    heading(doc, "摘要", 1)
    body(
        doc,
        "本项目以「三维场景实时渲染」为题，在浏览器端用 React 19 + TypeScript + Vite + Three.js（React-Three-Fiber）"
        "实现了一个可交互的四场景实时渲染 Demo：海洋、自然、城市、黑洞。四个场景共用一个 WebGL 上下文与一套渲染基础设施，"
        "通过「博物馆展台」这一统一的空间语言把差异极大的题材收进同一种构图里；每个场景自带参数契约、画质档与懒加载边界，"
        "在首页保持 200 KB 级首屏体积的同时，把着色器、几何与动效的成本限制在各自场景内部。",
    )
    body(
        doc,
        "技术上，本项目坚持「零外部资源」：地形、植被、建筑、云、星空、贴图全部程序化生成；效果实现以自写着色器与"
        "Three.js 材质补丁（onBeforeCompile 锚点注入）为主，包括屏幕空间体积光、史瓦西零测地线光线步进、"
        "立面 interior mapping、平面反射湿地、地形笔触贴图与树冠球法线着色等。工程上建立了三条自动校验："
        "TypeScript 类型检查、GLSL 语法与类型启发式校验（32 个着色器单元）、城市路网几何自检（生成规划图并断言建筑不穿模、"
        "道路几何闭合）。",
    )
    body(
        doc,
        "报告依次说明选题背景与目标、个人分工与推进过程、总体设计方案、四项关键技术实现（含参数与实测数据）、"
        "效果演示与验收、项目特色，并复盘了开发中 8 个典型渲染/工程事故的根因与修复，最后给出不足与后续工作。",
    )
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(6)
    r = p.add_run("关键词：")
    set_run_font(r, 12, True, cn=CN_HEAD)
    r = p.add_run("实时渲染；WebGL；着色器；React-Three-Fiber；风格化渲染；光线步进；性能预算")
    set_run_font(r, 12)

    new_page(doc)


def toc(doc):
    heading(doc, "目录", 1)
    entries = [
        ("1  选题背景与目标", 0),
        ("1.1 课程要求与个人基础", 1),
        ("1.2 为什么选「四场景 + 统一展台」", 1),
        ("1.3 设计目标与硬约束", 1),
        ("2  团队分工与开发过程", 0),
        ("2.1 分工方式", 1),
        ("2.2 五个阶段的推进", 1),
        ("2.3 协作机制：文档先行 + 参数契约 + 每轮可回退", 1),
        ("3  设计方案", 0),
        ("3.1 总体架构", 1),
        ("3.2 目录结构与职责", 1),
        ("3.3 路由、场景注册与懒加载", 1),
        ("3.4 参数系统：config.ts 即契约", 1),
        ("3.5 每帧的渲染时序与画质档", 1),
        ("3.6 展台：把不同题材放进同一种构图", 1),
        ("4  关键技术实现", 0),
        ("4.1 通用底座：材质补丁注入与噪声库", 1),
        ("4.2 海洋：焦散、体积光与鱼群", 1),
        ("4.3 自然：地形、笔触贴图、树冠与草", 1),
        ("4.4 城市：路网单一真源、立面室内映射与湿地反射", 1),
        ("4.5 黑洞：史瓦西零测地线光线步进", 1),
        ("5  效果演示与验收", 0),
        ("5.1 画面构成", 1),
        ("5.2 交互与参数面板", 1),
        ("5.3 截图清单（答辩采集用）", 1),
        ("5.4 自动化验收结果", 1),
        ("6  项目特色与亮点", 0),
        ("7  事故复盘：八个坑与它们的教训", 0),
        ("8  总结与展望", 0),
        ("附录 A  运行方式", 0),
        ("附录 B  场景参数默认值", 0),
        ("附录 C  工程目录与文件清单", 0),
        ("附录 D  技术栈版本", 0),
    ]
    for text, level in entries:
        p = doc.add_paragraph()
        p.paragraph_format.space_after = Pt(0)
        p.paragraph_format.space_before = Pt(1 if level == 0 else 0)
        p.paragraph_format.left_indent = Cm(0 if level == 0 else 0.9)
        p.paragraph_format.line_spacing = 1.05
        r = p.add_run(text)
        set_run_font(r, 11.5 if level == 0 else 10.5, level == 0, cn=CN_HEAD if level == 0 else CN_BODY)

    new_page(doc)


def chapter_background(doc):
    heading(doc, "1  选题背景与目标", 1)

    heading(doc, "1.1 课程要求与个人基础", 2)
    body(
        doc,
        "课程要求自选题目完成一个完整的图形学实践项目，考察点集中在三处：图形管线与着色器原理的理解、"
        "具体效果能否落到可运行的代码、以及工程组织与性能意识。我的基础是 Unity Shader 与简单的 WebGL，"
        "对「手写一遍顶点/片元着色器」不陌生，但对工程化的一整套渲染架构（资源管理、状态机、后处理链、性能预算）"
        "缺少实战经验，因此这个项目特意选在浏览器端做——它既保留着色器与管线的全部自由度，又逼着我把工程结构做扎实。",
    )
    body(
        doc,
        "选题还考虑了两点：一是要能在答辩现场直接打开浏览器演示，不依赖引擎与安装；二是要有足够的「原理密度」，"
        "即每个画面效果背后都能说出对应的图形学概念（辐照度与 BRDF、菲涅尔、体积散射、零测地线、屏幕空间后处理等），"
        "而不是只靠美术资源堆出来的观感。",
    )

    heading(doc, "1.2 为什么选「四场景 + 统一展台」", 2)
    body(
        doc,
        "单一场景容易出现两个问题：要么为了好看而堆砌资源，原理讲不深；要么为了讲原理而做成「一个个孤立的 Demo」，"
        "缺少整体感。我最终采用「四个自包含场景 + 一套共享渲染基础设施 + 统一的博物馆展台形态」的结构：",
    )
    bullet(doc, "四个场景覆盖四类渲染问题：介质散射（海洋）、地形与植被（自然）、人造光源与反射（城市）、相对论光线步进（黑洞）。")
    bullet(doc, "统一展台把尺度、构图、相机、光照与后处理收敛成一套骨架，场景之间只替换「中间三层」，避免四套互不相干的实现。")
    bullet(doc, "每个场景是一个独立分包，首页只加载元数据与缩略图，进入场景才按需加载代码与着色器，首屏体积极小。")

    heading(doc, "1.3 设计目标与硬约束", 2)
    body(
        doc,
        "项目一开始就定了几条不可谈判的约束，后续所有实现都在这些约束内取舍。这些约束既是技术要求，也是我给自己定的"
        "「不能靠堆料」的纪律：",
    )
    add_table(
        doc,
        ["约束", "内容", "为什么"],
        [
            ["零外部资源", "所有模型、贴图、天空、云、星空全部程序化生成，仓库不含二进制美术资产", "保证可复现、可解释，每个像素都能追到代码"],
            ["唯一 Canvas", "全站只有一个 WebGL 上下文，切场景不重建 renderer", "上下文重建代价高，且会丢失编译好的着色器"],
            ["单向依赖", "app → engine ← scenes；scenes 之间互不引用，复用品一律下沉 engine", "避免场景互相拖累，保证懒加载边界干净"],
            ["config 即契约", "参数只通过各场景 config.ts 声明，面板与 uniform 自动同步", "参数面板、默认值、文档三处同源，不会漂移"],
            ["性能预算", "high 档 ≤ 70 draw call / ≤ 300k 三角形（后按实测放宽到城市 160 DC）", "答辩演示必须稳定 40 FPS 以上"],
            ["每轮可回退", "每次改动都跑 typecheck+GLSL 校验+build 并单独提交", "效果调参易反复，必须能一键回到上一个可用点"],
        ],
        widths=[2.6, 8.2, 4.6],
        caption_text="表 1-1  项目的六条硬约束",
    )


def chapter_team(doc):
    heading(doc, "2  团队分工与开发过程", 1)

    heading(doc, "2.1 分工方式", 2)
    body(
        doc,
        "本项目是个人项目，没有队友分工；实际协作发生在「我」与「AI 编程助手」之间。为了避免 AI 把项目带偏，"
        "我把职责边界划得很清楚：",
    )
    add_table(
        doc,
        ["角色", "负责内容", "不负责"],
        [
            ["本人", "选题与美术方向、参考项目筛选、每轮验收与截图判断、参数最终取值、资产规划、答辩叙述", "不逐行手写全部着色器"],
            ["AI 助手", "按既定架构写实现与着色器、跑类型检查/构建/自检脚本、维护文档与提交记录", "不替我决定「好不好看」，不擅自扩大范围"],
        ],
        widths=[2.2, 9.4, 4.0],
        caption_text="表 2-1  分工边界",
    )
    body(
        doc,
        "这条边界是踩过坑之后才确立的：中途有一次我依据一段未经确认的上下文，让 AI 在水下场景尚未验收时直接开工自然场景，"
        "结果方向与预期不符，只能整体回退。此后固定成规矩——每个阶段结束先验收，再决定下一步；范围变更必须由我明确提出。",
    )

    heading(doc, "2.2 五个阶段的推进", 2)
    add_table(
        doc,
        ["阶段", "目标", "主要产出", "验收方式"],
        [
            ["P1 骨架", "工程可跑、首页与路由可用", "Vite+R3F 工程、唯一 Canvas、四场景占位、相机控制", "构建通过 + 四个路由可进入"],
            ["P2 地基", "四场景各有一个能看的画面", "展台形态、地形/海床、天空、云雾、基础光照", "截图确认构图与尺度"],
            ["P3 效果", "每个场景有 3–5 个可讲解的效果", "焦散、体积光、Boids、笔触地形、树冠、室内映射、湿地反射、零测地线", "逐效果对比参照图"],
            ["R3 参考移植", "按参考项目补齐风格与算法", "MOTHLIGHT（城市）与 Painted Valley（自然）两份拆解文档 + 移植", "与参照图并排比对"],
            ["收尾", "可交付", "清理调试代码与临时产物、文档分类、报告与打包", "四场景回归 + 构建体积核对"],
        ],
        widths=[2.2, 4.4, 5.4, 3.6],
        caption_text="表 2-2  五个阶段的推进与验收",
    )
    body(
        doc,
        "全程约 90 次提交。每个阶段内部再拆成「一次只改一类」的小步（例如城市立面就经历了尺度重算 → 顶点归心 → 窗格放大 → "
        "底层店铺 → 去装饰层 五次迭代），这是因为我无法在本机开浏览器，所有画面判断都依赖截图反馈，改动越小，越能定位是哪一步出的问题。",
    )

    heading(doc, "2.3 协作机制：文档先行 + 参数契约 + 每轮可回退", 2)
    body(doc, "三个机制保证了长周期迭代没有失控：")
    bullet(doc, "文档先行：动手前先把「要做什么、判据是什么」写成计划文档（如参考项目的逐文件拆解），再按文档改代码。")
    bullet(doc, "参数契约：每个场景的 config.ts 是唯一参数来源，面板、shader uniform、文档表格都从它派生，避免「面板调不动」这类问题。")
    bullet(doc, "每轮可回退：typecheck + GLSL 校验 + 几何自检 + build 全绿才提交，一次改动一个提交，事故时能直接 revert 到上一个可用点。")


def chapter_design(doc):
    heading(doc, "3  设计方案", 1)

    heading(doc, "3.1 总体架构", 2)
    body(
        doc,
        "整体是三层单向依赖：app 负责路由与装配，engine 提供唯一 Canvas 与全部共享渲染基础设施，scenes 各自自包含。"
        "契约层 types/scene.ts 定义场景元数据、参数 schema、展台配置与性能指标，三层都只依赖契约而不互相依赖。",
    )
    figure(doc, "fig_architecture.png")
    body(
        doc,
        "这一结构带来两个直接收益：一是切场景不需要重建 renderer，只是替换 Canvas 里的场景组件；二是场景可以独立分包，"
        "首页不需要任何 three.js 代码（第 6 章给出体积对比）。",
    )

    heading(doc, "3.2 目录结构与职责", 2)
    add_table(
        doc,
        ["目录", "职责", "典型文件"],
        [
            ["src/app", "入口、路由、场景注册、场景页面装配与状态机", "App.tsx / SceneView.tsx / useSceneRouter.ts / sceneRegistry.ts"],
            ["src/engine", "唯一 Canvas、相机控制、展台、光照、后处理、噪声库、性能探针", "SceneViewport.tsx / CameraController.tsx / DioramaBase.tsx / ScenePostFx.tsx"],
            ["src/components", "首页与场景 HUD：卡片、选择器、参数面板、加载与错误边界", "HomePage.tsx / SceneCard.tsx / SceneParamPanel.tsx"],
            ["src/scenes/<scene>", "场景自包含实现：config.ts（契约）+ Scene.tsx（装配）+ components/ + shaders/", "nature/terrain.ts、city/roadPlan.ts、space/shaders/blackHole.ts"],
            ["src/types", "唯一契约文件", "scene.ts"],
            ["scripts", "开发期自动校验：GLSL、城市路网几何自检、占位资产生成", "check-glsl.mjs / check-city-plan.ts"],
            ["docs", "架构、验收、资源、参考拆解与过程台账", "ARCHITECTURE.md / ACCEPTANCE.md / refs/"],
        ],
        widths=[3.0, 7.0, 5.6],
        caption_text="表 3-1  目录职责",
    )

    heading(doc, "3.3 路由、场景注册与懒加载", 2)
    body(
        doc,
        "路由不用 react-router，而是用 History API 实现了一个极简路由器：/ 是首页，/scene/<id> 是场景页。"
        "这里有一个容易忽略的细节——pushState 必须保留 window.location.search，否则任何带查询参数的外链都会失效。"
        "场景注册表 sceneRegistry 只存元数据（标题、缩略图、参数 schema、相机、展台、后处理配置）和一个动态 import 的 loader；"
        "首页渲染卡片时不需要加载场景代码，鼠标悬停时才 prefetch，点击进入才真正 import。",
    )
    body(
        doc,
        "场景装配处有一个必须写对的点：setState 传函数时要用 setSceneComponent(() => mod.default)。"
        "直接传 mod.default 会被 React 当成 updater 调用，参数是 null，表现为「进入场景全黑、返回首页也黑」。"
        "这是本项目第一个事故，详见第 7 章。",
    )

    heading(doc, "3.4 参数系统：config.ts 即契约", 2)
    body(
        doc,
        "每个场景的 config.ts 声明一组参数（key/label/type/default/min/max/step/说明），面板据此生成控件，"
        "场景的 Scene.tsx 从 store 读取数值并写入 material uniform。四个场景当前分别有 17 / 14 / 7 / 12 个参数（见附录 B），"
        "基本覆盖了「调得动才讲得清」的效果项：焦散强度与密度、云量、雾浓度、霓虹强度、盘面速度、积分精度等。",
    )
    body(
        doc,
        "参数链路刻意做成单向下行：panel → zustand store → Scene → uniform。「改一个 uniform 要重建材质」是常见坑，"
        "因此材质用 useMemo 建一次，数值变化只在 useEffect 里同步 uniform；改着色器源码本身则必须同时提升 "
        "customProgramCacheKey，否则 Three.js 会复用旧编译结果（第 7 章事故 7）。",
    )

    heading(doc, "3.5 每帧的渲染时序与画质档", 2)
    body(
        doc,
        "Canvas 内的装配顺序决定正确性：相机控制先写位姿，性能探针随后采样，场景再更新自己的动画状态，最后由后处理链输出。"
        "所有逐帧更新都写在 useFrame 里，禁止 setState——这是第一起事故的直接教训。",
    )
    figure(doc, "fig_frame.png")
    body(
        doc,
        "画质档（低/中/高，Q 键切换）不是简单的分辨率开关，而是同时影响：dpr 上下限、阴影贴图分辨率、"
        "后处理是否启用、植被/雨量/粒子的实例数量、以及部分着色器的步数（如黑洞 high 28 步、medium 16 步）。"
        "这样低档在集成显卡上也能维持可用帧率，高档才给出完整效果。",
    )
    add_table(
        doc,
        ["档位", "dpr", "阴影", "后处理", "代表数量级", "目标"],
        [
            ["低", "0.75–1", "1024", "关闭", "草 13k / 雨 700 / 黑洞 16 步", "集显 ≥ 30 FPS"],
            ["中", "1–1.5", "1536", "部分（无景深）", "草 20k / 雨 1400 / 黑洞 16 步", "独显 ≥ 50 FPS"],
            ["高", "1–2", "2048", "全开", "草 26k / 雨 2200 / 黑洞 28 步", "独显 ≥ 40 FPS"],
        ],
        widths=[1.6, 1.8, 1.6, 3.4, 5.4, 2.8],
        caption_text="表 3-2  画质档的实际含义",
    )

    heading(doc, "3.6 展台：把不同题材放进同一种构图", 2)
    body(
        doc,
        "四个场景的空间尺度差异极大（海床 55 单位、地形 54 单位、城市街区 40 单位、黑洞视界 1 单位），"
        "如果各自设定相机与光照，切换场景时观众会失去空间参照。解决方案是统一的「博物馆展台」：",
    )
    bullet(doc, "一个实心正方体底座，顶面是极薄的地基切片，切片侧面露出被切开的地层剖面（颜色来自场景配色）。")
    bullet(doc, "场景内容按 halfSize 等比缩放并坐落在切片上，相机与光照由 engine 统一控制，只读取各场景的机位与灯光参数。")
    bullet(doc, "比例基准取「单行道宽 ≈ 一辆车宽 ≈ 1.78 m/单位」：城市里车行道 9 单位、街区 25.5 单位、塔高 90 单位，"
              "换算后与真实街区比例接近，这是参考 MOTHLIGHT 的城市常数（BLOCK 60 m、ROAD 16 m）反推出来的。")
    body(
        doc,
        "这个决定后来救了项目：当城市反复出现「楼太高/车太大/窗太密」的观感问题时，只要回到「以路宽为基准」这一条，"
        "就能把尺度一次性调对，而不是逐个模型去猜。",
    )


def chapter_tech(doc):
    heading(doc, "4  关键技术实现", 1)
    body(
        doc,
        "本章按「问题 → 原理 → 实现位置 → 参数与实测」的顺序介绍关键技术。所有效果都是自写着色器或对 Three.js 内置材质的"
        "定向补丁，没有引入第三方效果库（除 postprocessing 的后处理框架）。",
    )

    heading(doc, "4.1 通用底座：材质补丁注入与噪声库", 2)
    body(
        doc,
        "问题：想要 PBR 的正确光照，又想在大面积表面上叠加程序化细节（窗格、积水、焦散）。"
        "完全自写材质会失去 PBR 的光照与阴影，完全用贴图又违背「零外部资源」。",
        bold_lead="",
    )
    body(
        doc,
        "做法：用 MeshStandardMaterial + onBeforeCompile 做「字符串锚点注入」——把片元着色器按 #include <common>、"
        "<roughnessmap_fragment>、<emissivemap_fragment> 等锚点切开，在中间插入自己的计算，同时补齐所需 varying。"
        "这条路线的三个硬性注意点：①同一锚点只能替换一次，多个效果要合并到一次替换里；②新增 varying 必须在顶点着色器里同步声明，"
        "否则链接期报错；③改过着色器源码后必须更换 customProgramCacheKey，否则 Three.js 复用旧程序。",
    )
    body(
        doc,
        "公共噪声库 src/engine/shaders/noise.ts 提供 hash/value noise/fbm/ridge，被地形、云、立面、水面、黑洞背景共用，"
        "保证各场景的噪声风格一致（也便于统一调整「颗粒感」）。",
    )

    heading(doc, "4.2 海洋：焦散、体积光与鱼群", 2)
    body(
        doc,
        "海床焦散：以两层 fbm 与其梯度构造「光斑网络」，用世界坐标采样后叠加到海床材质的漫反射上，并让光斑随水深衰减；"
        "为抑制近处过曝，叠加量乘了一个 headroom 系数（反照率越高叠加越少），这也是「焦散发红」事故的修复手段。"
        "参数：焦散强度 0.38、密度 0.22、速度 0.55。",
        bold_lead="",
    )
    body(
        doc,
        "丁达尔（屏幕空间体积光）：先用半分辨率深度 pass 拿到遮挡，再沿屏幕径向做 28 步（high）或 16 步（medium）累积。"
        "这里有个隐蔽的坑：循环上界写成了 MARCH_STEPS 宏，但着色器从未注入该宏，导致整条 pass 编译失败、静默不渲染，"
        "界面表现是「开了和没开一样」。修复后还做了两件事——用深度重建像素世界坐标，把水面之上的像素裁掉（避免光柱穿出水面）；"
        "深度纹理改用线性过滤并用逐像素抖动打散径向条带。",
        bold_lead="",
    )
    body(
        doc,
        "鱼群：Boids 三力（分离/对齐/聚合）+ 椭圆巡游目标 + 个体正弦漫游，模型侧用 InstancedMesh 一次绘制；"
        "鱼体按「银白瘦长」着色（低金属度 + 冷色自发光边），符合参考图里鱼群剪影的读法。数量 44（可调 0–90），"
        "另有 wave/orbit 两种旧模式保留用于对比。",
        bold_lead="",
    )
    body(
        doc,
        "介质吸收：用 FogExp2 做体积衰减，雾色取偏青绿的高饱和值，并配合 Backdrop 的深水渐变制造「远处亮、近处暗」的通透感。"
        "水体浓度 0.08（可调 0.012–0.16）。",
        bold_lead="",
    )

    heading(doc, "4.3 自然：地形、笔触贴图、树冠与草", 2)
    body(
        doc,
        "地形：以「河心线 + SDF」生成河谷——先算到河心线的距离场，再按连续曲线向下切（bed × ramp），"
        "并在过渡带叠加小尺度噪声让岸线有进退，避免出现「平底 + 直壁」的台阶感。地形 54×54 单位、170 段网格，"
        "顶点色按高度/坡度/河岸三类权重混合，山体改为「受光暖褐 / 背光冷青」两色窄过渡，去掉中间灰。",
        bold_lead="",
    )
    body(
        doc,
        "笔触贴图（借自 Painted Valley 的 strokes 思路）：在 512² canvas 上用三层笔触（70 个宽软斑 + 420 条带方向短笔 + "
        "900 个小点）画出可无缝平铺的亮度图，再做两遍滑窗模糊；地形按世界坐标以 0.055 / 0.21 / 0.85 三个尺度采样叠加，"
        "让近处是「一笔一笔」的质感、远处自动退化成大色块。",
        bold_lead="",
    )
    body(
        doc,
        "树冠：不用锥体，而是把若干「叶卡」（带叶片贴图的四边形）按球壳分布组成团簇，顶点着色器用 aBall 属性把整团当作"
        "一个球来算受光（避免每张卡片各自法线导致破碎），片元再用四段高饱和色阶（深青 → 暗绿 → 中绿 → 黄绿）区分明暗，"
        "并加一层逆光透射。树 104 棵，分 5 个生境带（山脊/山脚/平原边缘/河岸/坡地）。",
        bold_lead="",
    )
    body(
        doc,
        "草：26000 株交叉双片叶，叶形 0.088 宽 × 0.95 高（这个数字是「太粗太大」两轮返工后定下来的），"
        "顶点着色器按世界坐标格哈希给每株独立相位做风摆，颜色走同一套色阶并受「天光 + 太阳 + 逆光」三项影响，"
        "远处用 smoothstep(24,68) 融进地面色。",
        bold_lead="",
    )
    body(
        doc,
        "云与水面：云用椭圆 billboard 团簇 + 两层 fbm 侵蚀边缘，并用 smoothstep 把云底切平（积云的逆温层特征）；"
        "水面用多组 Gerstner 波叠加 + 菲涅尔混合天光与泡沫，岸边按相对深度生成一圈泡沫带。",
        bold_lead="",
    )

    heading(doc, "4.4 城市：路网单一真源、立面室内映射与湿地反射", 2)
    body(
        doc,
        "路网单一真源：city/roadPlan.ts 用「圆角 L 形车道 + 人行道 + 全息路 + 灯位 + 建筑包围盒」描述整座城市，"
        "场景渲染、几何自检、规划图生成三处都读它。自检脚本 scripts/check-city-plan.ts 会断言：建筑不穿模、不穿地、"
        "道路几何闭合、灯高与路宽成比例，并输出 docs/refs/plan/city-plan.svg 作为俯视参考图。"
        "当前参数：展台 40×40、车行道 9、人行道 5.5、街区 25.5、三栋楼 90/52/26、建筑占地 41%。",
        bold_lead="",
    )
    body(
        doc,
        "立面 interior mapping（借自 MOTHLIGHT）：不为每栋楼建室内模型，而是在片元里把窗格内的视线与「窗后 0.9 单位深的盒子」求交，"
        "根据交点位置画出后墙、天花板、地板与家具色块，并用视差让不同角度看到不同房间。配套还做了：米制窗格（按楼宽自动取整列数）、"
        "亮灯率与整层成组、半拉百叶、窗框、掠射反光、远景混到平均亮度。",
        bold_lead="",
    )
    body(
        doc,
        "湿地反射：车行道与人行道共用一套湿面材质（积水遮罩 + 粗糙度分级 + 涟漪法线），再叠一层 Reflector 平面反射，"
        "对倒影按「干湿」做模糊分级（水洼中心接近镜面、湿沥青被纵向拉长糊开），并加了自建登记表把贴地的加法图层排除出镜像 pass，"
        "否则它们会被反射成彩色碎斑。",
        bold_lead="",
    )
    body(
        doc,
        "局部假泛光：本项目放弃了全屏 Bloom——这套自发光材质一旦叠 Bloom 就会整屏发白（阈值抬到 2.2 也一样）。"
        "改为在光源处贴加法混合的径向光晕 Sprite（路灯 3.4 单位、全息屏 22 单位、灯箱 11×4.6、交通灯 1.1），"
        "亮度由 opacity 封顶、面积固定，因此数量再多也不会把画面推爆。",
        bold_lead="",
    )

    heading(doc, "4.5 黑洞：史瓦西零测地线光线步进", 2)
    body(
        doc,
        "这是全场唯一「物理驱动」的着色器：屏幕每个像素反解出一条世界空间射线，然后在史瓦西度规下积分其轨迹。"
        "关键公式是轨道方程的二阶形式  a = −1.5·rs·h²·r / |r|⁵ （h 为比角动量，沿轨迹守恒），"
        "用速度 Verlet 积分并自适应步长（dt 与 r² 成正比，靠近视界时自动变细）。",
        bold_lead="",
    )
    body(
        doc,
        "盘面成像：当轨迹穿过赤道面（y 变号）时按线性插值求交点，若交点半径落在 2.2–9.6 之间则采样吸积盘颜色。"
        "由于光线可能多次穿盘，「一次穿盘」的写法会漏掉光子环与盘的背面上像，因此循环内多次采样并按透射率累积"
        "（transmittance 衰减），这也是画面里盘面上方出现「环」的来源。",
        bold_lead="",
    )
    body(
        doc,
        "多普勒与引力红移：盘面自转速度按开普勒分布 ∝ r^-1.5，视线方向的多普勒因子按 (1/(γ(1−βcosθ)))³ 放大，"
        "再乘引力红移近似；色温从内侧蓝白过渡到外侧橙红。背景是程序化星空：三层球壳哈希星点（密度 0.00022/0.0006/0.0016）、"
        "按星等调亮度与色温、缓慢闪烁（周期 3–18 秒），外加团块化的星云与银河带。",
        bold_lead="",
    )
    body(
        doc,
        "性能：全屏 raymarch 是四个场景里最贵的单 pass，因此按画质档给步数（high 28 / medium 16 / low 关闭），"
        "并在透射率低于阈值时提前退出。参数面板开放「积分精度 / 盘面速度 / 多普勒增亮 / 引力透镜 / 光子环粗细与半径 / 曝光」共 12 项。",
        bold_lead="",
    )


def chapter_demo(doc):
    heading(doc, "5  效果演示与验收", 1)

    heading(doc, "5.1 画面构成", 2)
    body(
        doc,
        "四个场景共享同一套底层（展台 + 天空 + 体积雾 + 后处理），差异集中在中间三到四层。下图给出各场景「画面上看到的东西"
        "分别来自哪一层」，答辩演示时可按这个顺序逐层说明。",
    )
    figure(doc, "fig_layers.png")

    heading(doc, "5.2 交互与参数面板", 2)
    add_table(
        doc,
        ["操作", "作用"],
        [
            ["左键拖动 / 滚轮 / 中键或右键拖动", "旋转 / 缩放 / 平移（轨道相机，带阻尼与距离限制）"],
            ["R", "复位视角（瞬移回默认机位）"],
            ["D", "打开或关闭参数面板（右侧，滑条 + 数值框 + 分组）"],
            ["Q 或右上角「低/中/高」", "切换画质档"],
            ["首页 ← → / ↵", "切换场景卡片 / 进入选中场景"],
        ],
        widths=[6.4, 9.6],
        caption_text="表 5-1  交互一览",
    )
    body(
        doc,
        "参数面板按「场景语义」分组（海洋：鱼群/水体/焦散/海面/光束/植被/颗粒/画面；城市：霓虹/交通/天气/画面……），"
        "每个滑条右侧有数值框可直接输入，面板底部提示「D 关闭 · R 重置视角」。",
    )

    heading(doc, "5.3 截图清单（答辩采集用）", 2)
    body(
        doc,
        "由于开发环境无法启动浏览器，报告中的画面效果以「分层示意 + 参数表」呈现，实际截图建议在答辩前按下面清单采集，"
        "每张都对应一个可讲解的技术点：",
    )
    add_table(
        doc,
        ["序号", "场景与机位", "参数建议", "要说清的点"],
        [
            ["图 5-2", "海洋：默认机位略抬高，high 画质", "默认参数", "焦散网络、光柱收束、鱼群聚集、远处体积吸收"],
            ["图 5-3", "海洋：贴近海床俯视", "焦散强度 0.55 / 密度 0.3", "焦散的高频细节与「近处不过曝」的 headroom 处理"],
            ["图 5-4", "自然：默认机位", "云量 0.35 / 云层高度 10", "笔触地形、树冠色阶、草的笔触感、云底切平"],
            ["图 5-5", "自然：河谷低机位", "默认参数", "岸线曲线、水面菲涅尔与岸边泡沫"],
            ["图 5-6", "城市：默认机位", "霓虹强度 1.1 / 雨量 0.3", "立面室内映射（视差）、湿地反射分级、假泛光、雨"],
            ["图 5-7", "城市：路口近景", "湿面反射 0.6", "积水遮罩与涟漪、全息斑马线、车流与车灯"],
            ["图 5-8", "黑洞：默认机位", "积分精度 1.0 / 盘面亮度 1.15", "多重穿盘成像、光子环、多普勒增亮、星空闪烁"],
            ["图 5-9", "任一场景 + 参数面板", "任意", "参数系统与画质档（架构讲解用）"],
        ],
        widths=[1.4, 5.2, 4.0, 5.8],
        caption_text="表 5-2  答辩截图采集清单",
    )

    heading(doc, "5.4 自动化验收结果", 2)
    body(
        doc,
        "项目建立了一套可在无浏览器环境下执行的验收流程，每次改动都跑：",
    )
    add_table(
        doc,
        ["检查", "命令", "当前结果"],
        [
            ["类型检查", "npx tsc -b", "通过（strict，无 any）"],
            ["GLSL 校验", "npm run check:glsl", "32 个完整着色器单元，0 个问题（语法 + 类型启发式）"],
            ["几何自检", "npm run check:plan", "城市：建筑不穿模/不穿地、道路闭合、灯高与路宽成比例，全部通过"],
            ["生产构建", "npx vite build", "608 ms；入口 206 KB（gzip 67 KB），四场景独立分包"],
            ["运行冒烟", "curl 五个路由", "/、/scene/ocean|nature|city|space 全部 200"],
        ],
        widths=[2.8, 5.0, 8.0],
        caption_text="表 5-3  验收结果",
    )


def chapter_features(doc):
    heading(doc, "6  项目特色与亮点", 1)

    heading(doc, "6.1 零外部资源，全部可解释", 2)
    body(
        doc,
        "仓库不含任何二进制美术资产：地形是噪声与 SDF 生成的，植被是程序化几何，立面的窗与室内是片元里算的，"
        "云是 billboard 团簇，星空是哈希函数。好处是每个像素都能追溯到一行代码，答辩时可以任意放大细节而不怕「这是下载的模型」。",
    )

    heading(doc, "6.2 一个 Canvas 承载四种完全不同的渲染", 2)
    body(
        doc,
        "从介质散射到相对论光线步进，四个场景的渲染成本与所需状态完全不同，但共享同一个 WebGL 上下文、同一套相机与后处理骨架；"
        "切换场景只替换 Canvas 内的场景组件。这让「多场景」不再是四份互不相干的代码。",
    )

    heading(doc, "6.3 把着色器也纳入自动校验", 2)
    body(
        doc,
        "GLSL 的报错在浏览器里表现为「整屏黑」或「某个效果静默消失」，很难定位。项目用 @shaderfrog/glsl-parser 写了一个校验脚本："
        "扫描所有 /* glsl */ 模板字符串，递归展开 ${CONST} 拼接，只校验含 main 的完整单元，并附加几条针对本项目踩过坑的启发式规则"
        "（例如 vec2 = abs(vec3) 这类维度错误、未定义宏）。目前覆盖 32 个单元、0 问题。",
    )
    body(
        doc,
        "城市还有一份几何自检：脚本会重新计算建筑包围盒与道路几何，断言「不穿模、不穿地、道路闭合」，"
        "并输出一张俯视规划图。它替代了「在浏览器里肉眼看看对不对」，把观感问题变成可回归的数值断言。",
    )

    heading(doc, "6.4 性能工程：首屏 1.17 MB → 202 KB", 2)
    body(
        doc,
        "首屏体积最初有 1.17 MB。做法不是压缩代码，而是调整模块边界：把 SceneView 与 HeroPlanet 改为懒加载、"
        "把城市 config 对 roadPlan（进而对 three）的依赖拆成独立的 scale 常量、移除手写的 manualChunks（手写分包会让"
        "打包器把共享模块反向挂回入口）。最终入口 206 KB，首页不含 three.js。",
    )
    figure(doc, "fig_perf.png")
    body(
        doc,
        "另一个性能纪律是「每帧不 setState」与「材质只建一次、只同步 uniform」。这两条把城市从 8 FPS 拉回 60 FPS 量级，"
        "也是第 7 章事故 1 的教训。",
    )

    heading(doc, "6.5 文档即工程产物", 2)
    body(
        doc,
        "docs/ 下按「架构 / 验收 / 台账 / 资源 / 参考拆解」分类：ARCHITECTURE 里有一张历史事故表（现象、根因、修复、教训），"
        "STATUS 是逐轮台账，refs/ 是三个参考项目的逐文件拆解与移植清单。答辩时任何一个「为什么这么做」都能翻到出处。",
    )


def chapter_incidents(doc):
    heading(doc, "7  事故复盘：八个坑与它们的教训", 1)
    body(
        doc,
        "这一章是本项目最有价值的工程记录：下面每一条都曾让画面「全黑」「全白」或「效果消失」，且现象与根因往往相隔很远。",
    )
    add_table(
        doc,
        ["#", "现象", "根因", "修复与教训"],
        [
            ["1", "进入场景全黑，返回首页也黑", "setState 传入了组件函数本身，React 把它当 updater 以 null 调用", "setSceneComponent(() => mod.default)；TS 拦不住这种情况，需在装配处写注释"],
            ["2", "城市整屏纯白/纯黑交替", "EffectComposer 的 multisampling=4 与 Bloom 的 half-float RT 组合产出垃圾帧缓冲", "multisampling 固定 0，抗锯齿交给渲染器/后期各自处理"],
            ["3", "丁达尔开了和没开一样", "片元循环上界用了未注入的宏 MARCH_STEPS，整条 pass 编译失败", "defines 注入宏；编译失败的表现是「黑屏 + 帧率反而升高」，可作指纹"],
            ["4", "海面变成放射状条纹", "把海面几何从 PlaneGeometry 换成 CircleGeometry，而后者只有中心+一圈边缘点，无径向细分", "换图元前确认它是否有网格细分；改回平面 + 径向淡出"],
            ["5", "整场 PBR 发白，基础色材质正常", "一次性 CubeCamera 捕获把白值烘进 scene.environment", "环境捕获改为可选/延迟到首帧稳定后；对照「不吃 IBL 的材质」可快速定位"],
            ["6", "楼体大面积过曝成白块", "自发光钳位写在了店铺分支内部，窗光/街光未被约束，越过 Bloom 阈值", "钳位放在补丁末尾全局生效；按「峰值×面积」给加法面定预算"],
            ["7", "删了积水但画面还有水洼", "改过着色器源码却没更新 customProgramCacheKey，复用旧编译程序", "改 shader 必 bump cache key；热更新时尤其要小心"],
            ["8", "面板调参数没反应", "材质创建时未把 uniforms 暴露给组件（userData.uniforms 缺失）", "材质工厂统一挂 userData.uniforms，组件只同步值"],
        ],
        widths=[0.9, 4.0, 5.6, 5.6],
        caption_text="表 7-1  八次事故的现象—根因—修复",
    )
    body(
        doc,
        "共同教训有两条：第一，WebGL 的失败模式高度「非局部」——一个宏没定义可以让一个 pass 静默消失，"
        "一个顶点属性错位可以让整片地面被拉成条纹，因此必须建立「可二分」的排查手段（开关、探针、离线校验）；"
        "第二，报错信息比猜测值钱得多，后期几次定位都是靠控制台里的具体编译错误一次命中的。",
    )


def chapter_summary(doc):
    heading(doc, "8  总结与展望", 1)
    body(
        doc,
        "这个项目完成了四件事：一个可交互的四场景实时渲染 Demo、四套可讲解的着色器技术、一条把着色器与几何纳入自动校验的工程链路、"
        "以及一份能复盘的文档体系。对我个人而言，最大的收获不是某个具体效果，而是「如何把图形学原理落成可交付的工程」——"
        "包括性能预算怎么定、参数怎么组织、效果反复时怎么定位、以及什么时候该放弃一个技术路线（例如全屏 Bloom）。",
    )
    body(doc, "仍存在的不足：", bold_lead="")
    bullet(doc, "画面风格尚未完全统一：城市偏写实霓虹，自然偏高饱和风格化，两者放在一起仍有割裂感。")
    bullet(doc, "城市的湿面反射只有单个平面，人行道与车行道存在高差，反射在两者交界处会露出接缝。")
    bullet(doc, "自然远景仍以地形 + 林带为主，缺少云影、地面阴影遮蔽等大尺度间接光。")
    bullet(doc, "黑洞的盘面温度分布是解析近似，未做真正的辐射转移。")
    body(doc, "后续可以沿着三条线推进：", bold_lead="")
    bullet(doc, "资产管线：文档里已有外部模型接入流程与红线（面数、贴图尺寸、材质规范、替换点登记），可将占位几何替换为真实模型。")
    bullet(doc, "渲染技术：屏幕空间反射（SSR）、体积雾、GPU 相机跟随草环（Painted Valley 做法）、时间性抗锯齿。")
    bullet(doc, "工程化：把 GLSL 校验升级为真正的语义编译（glslang）、加入帧时间预算的自动回归、移动端适配与降级策略。")


def appendix(doc):
    heading(doc, "附录 A  运行方式", 1)
    body(doc, "环境要求：Node.js ≥ 20（推荐 22），包管理用 npm。", indent=True)
    body(doc, "安装与启动（首次安装约 2–3 分钟）：", bold_lead="")
    code_block(
        doc,
        "npm install --cache ./.npm-cache\n"
        "npm run dev            # 打开 http://127.0.0.1:5173/\n"
        "npm run check          # 类型检查 + GLSL 校验 + 城市几何自检\n"
        "npm run build          # 生产构建（输出 dist/）\n"
        "npm run preview        # 本地预览构建产物",
    )
    body(
        doc,
        "注意：本机 npm 缓存目录被重定向到工作区内，因此安装/构建命令统一带 --cache ./.npm-cache；"
        "dev 端口若被占用，用 npx vite --host 127.0.0.1 --port 5173 --strictPort 会直接报错而不是静默换端口。",
    )
    body(doc, "常见问题：", bold_lead="")
    bullet(doc, "画面全黑：先看控制台是否有 shader 编译错误（本项目多数黑屏是编译失败）。")
    bullet(doc, "改了 shader 但画面没变：强制刷新（Ctrl+Shift+R），必要时删除 node_modules/.vite 缓存。")
    bullet(doc, "帧率低：右上角切到「低」画质档，或关闭参数面板里的景深。")

    heading(doc, "附录 B  场景参数默认值", 1)
    names = {"ocean": "海洋", "nature": "自然", "city": "城市", "space": "黑洞"}
    for key, label in names.items():
        items = PARAMS[key]
        rows = []
        for it in items:
            rng = "—"
            if it["min"] and it["max"]:
                rng = f'{it["min"]} ~ {it["max"]}'
            rows.append([it["label"], it["key"], it["default"], rng, it["type"]])
        add_table(
            doc,
            ["参数", "键名", "默认值", "范围", "类型"],
            rows,
            widths=[3.4, 4.4, 2.6, 3.4, 2.0],
            size=9,
            caption_text=f"表 B-{list(names).index(key) + 1}  {label}场景参数（共 {len(items)} 项）",
        )

    heading(doc, "附录 C  工程目录与文件清单", 1)
    code_block(
        doc,
        "project/\n"
        "├─ src/\n"
        "│  ├─ app/          App.tsx  SceneView.tsx  useSceneRouter.ts  sceneRegistry.ts\n"
        "│  ├─ engine/       SceneViewport  CameraController  DioramaBase  ScenePostFx\n"
        "│  │                ViewportEnvironment  StageLight  MetricsProbe  shaders/noise.ts\n"
        "│  ├─ components/   home/（HomePage SceneCard SceneSelector HeroPlanet）\n"
        "│  │                scene/（HUD SceneParamPanel LoadingScreen ErrorBoundary）\n"
        "│  ├─ scenes/\n"
        "│  │  ├─ underwater/  config.ts Scene.tsx components/ shaders/ terrain.ts fishSchooling.ts\n"
        "│  │  ├─ nature/      config.ts Scene.tsx components/ shaders/ terrain.ts terrainMaterial.ts\n"
        "│  │  │               style.ts vegetation/crown.ts paintCanvas.ts\n"
        "│  │  ├─ city/        config.ts Scene.tsx scale.ts roadPlan.ts cityMaterials.ts components/\n"
        "│  │  └─ space/       config.ts Scene.tsx shaders/blackHole.ts components/BlackHole.tsx\n"
        "│  ├─ types/scene.ts        唯一的类型与参数契约\n"
        "│  └─ styles/global.css\n"
        "├─ scripts/        check-glsl.mjs  check-shader-snippets.mjs  check-city-plan.ts  make-placeholders.mjs\n"
        "├─ docs/           ARCHITECTURE.md  ACCEPTANCE.md  STATUS.md  RESOURCES.md  ASSET_PIPELINE.md\n"
        "│                 README.md（索引）  refs/（参考拆解 + 目标图 + 规划图）  assets/ASSET_REGISTER.md\n"
        "├─ public/         程序化占位资产（SVG 缩略图、占位 GLB/PNG）\n"
        "└─ report/         本报告与生成脚本（figs.py / build_report.py）\n",
    )

    heading(doc, "附录 D  技术栈版本", 1)
    add_table(
        doc,
        ["依赖", "版本", "用途"],
        [
            ["React / React DOM", "19.1.10", "UI 与状态"],
            ["TypeScript", "7.0.2", "类型系统（strict）"],
            ["Vite", "8.3.8", "开发服务器与构建"],
            ["three", "0.187.0", "WebGL 渲染核心"],
            ["@react-three/fiber", "9.8.2", "React 与 three 的声明式桥接"],
            ["@react-three/drei", "10.7.9", "少量辅助组件"],
            ["postprocessing / @react-three/postprocessing", "6.39.6 / 3.2.2", "后处理链框架"],
            ["zustand", "5.1.0", "轻量状态（参数与场景状态）"],
            ["@shaderfrog/glsl-parser", "7.0.1", "GLSL 离线校验"],
        ],
        widths=[6.4, 3.0, 6.6],
        caption_text="表 D-1  主要依赖",
    )

    heading(doc, "参考项目与致谢", 1)
    body(
        doc,
        "实现过程中深入阅读并移植了三个开源项目的手法（均在 docs/refs/ 留有逐文件拆解）：",
    )
    bullet(doc, "MOTHLIGHT（hahaliu1029/fable5.2demo）：城市比例常数、立面室内映射、湿地反射与后处理链。")
    bullet(doc, "Painted Valley（blendi）：笔触贴图、树冠球法线与色阶、相机跟随草环的思路。")
    bullet(doc, "Tidebell / Abyssal Garden / Petalwake：水下逐通道吸收、光柱与「同一世界的不同细节等级」的思路。")
    body(doc, "感谢课程提供的图形学基础训练，也感谢这些开源作者把工程细节公开出来。")


def code_block(doc, text: str):
    for line in text.rstrip("\n").split("\n"):
        p = doc.add_paragraph()
        pf = p.paragraph_format
        pf.space_after = Pt(0)
        pf.space_before = Pt(0)
        pf.line_spacing = 1.15
        pf.left_indent = Cm(0.6)
        r = p.add_run(line if line else " ")
        set_run_font(r, 9.5, cn=CN_BODY, en="Consolas")
        shade_paragraph(p, "F3F5F7")


def shade_paragraph(p, hex_color: str):
    ppr = p._element.get_or_add_pPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), hex_color)
    ppr.append(shd)


def main():
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else BASE / "report.docx"
    out.parent.mkdir(parents=True, exist_ok=True)

    doc = setup_document()
    cover(doc)
    abstract(doc)
    toc(doc)
    chapter_background(doc)
    chapter_team(doc)
    chapter_design(doc)
    chapter_tech(doc)
    chapter_demo(doc)
    chapter_features(doc)
    chapter_incidents(doc)
    chapter_summary(doc)
    appendix(doc)

    doc.save(out)
    print(f"written: {out}")
    print(f"paragraphs: {len(doc.paragraphs)}, tables: {len(doc.tables)}")


if __name__ == "__main__":
    main()
