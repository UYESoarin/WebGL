"""按课程原模板格式生成《计算机图形综合实验报告》。

版式对齐 init 里的历史模板（实验三报告）：
  页面 Letter 21.59×27.94 cm，页边距 左右 3.175 / 上下 2.54 cm；
  首行三行居中标题（16pt / 12pt / 14pt 加粗，宋体+Times New Roman）；
  一级标题「一、」14pt 加粗，二级标题「3.1」12pt 加粗，
  正文 12pt、段后 3pt、无首行缩进；有序/无序列表用 List Number / List Bullet；
  代码块 10.5pt、左缩进 0.21in。

用法：python report/build_report_v2.py [输出路径]
"""
from __future__ import annotations

import sys
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Inches, Pt

ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "assets"

CN_BODY = "宋体"
CN_HEAD = "黑体"
EN_FONT = "Times New Roman"

# ---------------- 版式工具 ----------------


def set_run(run, size: float, bold: bool = False, cn: str = CN_BODY, en: str = EN_FONT) -> None:
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.name = en
    rpr = run.element.get_or_add_rPr()
    fonts = rpr.find(qn("w:rFonts"))
    if fonts is None:
        fonts = OxmlElement("w:rFonts")
        rpr.append(fonts)
    fonts.set(qn("w:ascii"), en)
    fonts.set(qn("w:hAnsi"), en)
    fonts.set(qn("w:eastAsia"), cn)


def para(
    doc: Document,
    text: str = "",
    size: float = 12,
    bold: bool = False,
    align: WD_ALIGN_PARAGRAPH | None = None,
    space_after: float = 3,
    space_before: float = 0,
    style: str | None = None,
    cn: str = CN_BODY,
    first_line: float | None = None,
):
    p = doc.add_paragraph(style=style) if style else doc.add_paragraph()
    pf = p.paragraph_format
    pf.space_after = Pt(space_after)
    pf.space_before = Pt(space_before)
    pf.line_spacing = 1.0
    if align is not None:
        p.alignment = align
    if first_line is not None:
        pf.first_line_indent = Pt(first_line)
    if text:
        run = p.add_run(text)
        set_run(run, size, bold, cn=cn)
    return p


def h1(doc: Document, text: str) -> None:
    para(doc, text, size=14, bold=True, space_before=10, space_after=5)


def h2(doc: Document, text: str) -> None:
    para(doc, text, size=12, bold=True, space_before=6, space_after=3)


def h3(doc: Document, text: str) -> None:
    para(doc, text, size=12, bold=True, space_before=4, space_after=2)


def bullets(doc: Document, items: list[str], numbered: bool = False) -> None:
    for text in items:
        p = doc.add_paragraph(style="List Number" if numbered else "List Bullet")
        pf = p.paragraph_format
        pf.space_after = Pt(2)
        pf.line_spacing = 1.0
        run = p.add_run(text)
        set_run(run, 12)


def code(doc: Document, text: str, size: float = 10.5) -> None:
    for line in text.rstrip("\n").split("\n"):
        p = doc.add_paragraph()
        pf = p.paragraph_format
        pf.space_after = Pt(0)
        pf.space_before = Pt(0)
        pf.line_spacing = 1.0
        pf.left_indent = Inches(0.21)
        run = p.add_run(line if line else " ")
        set_run(run, size, cn=CN_BODY, en="Consolas")


def shade(cell, color: str) -> None:
    tcpr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), color)
    tcpr.append(shd)


def table(doc: Document, header: list[str], rows: list[list[str]], widths: list[float] | None = None,
          caption: str | None = None, size: float = 10.5) -> None:
    if caption:
        para(doc, caption, size=10.5, bold=False, align=WD_ALIGN_PARAGRAPH.CENTER, space_before=4, space_after=2)
    t = doc.add_table(rows=1, cols=len(header))
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = False
    if widths:
        layout = OxmlElement("w:tblLayout")
        layout.set(qn("w:type"), "fixed")
        t._tbl.tblPr.append(layout)
    for i, text in enumerate(header):
        cell = t.rows[0].cells[i]
        cell.text = ""
        p = cell.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_after = Pt(0)
        run = p.add_run(text)
        set_run(run, size, bold=True)
        shade(cell, "EDF2F7")

    trpr = t.rows[0]._tr.get_or_add_trPr()
    trpr.append(OxmlElement("w:tblHeader"))

    for row in rows:
        tr = t.add_row()
        tr._tr.get_or_add_trPr().append(OxmlElement("w:cantSplit"))
        for i, text in enumerate(row):
            cell = tr.cells[i]
            cell.text = ""
            p = cell.paragraphs[0]
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing = 1.0
            run = p.add_run(text)
            set_run(run, size)

    if widths:
        for i, w in enumerate(widths):
            t.columns[i].width = Cm(w)
            for row in t.rows:
                row.cells[i].width = Cm(w)
    para(doc, "", size=6, space_after=2)


def figure(doc: Document, name: str, caption: str, width_cm: float = 14.6) -> None:
    path = ASSETS / name
    if not path.exists():
        return
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(2)
    p.add_run().add_picture(str(path), width=Cm(width_cm))
    p.paragraph_format.keep_with_next = True
    cap = para(doc, caption, size=10.5, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=6)
    cap.paragraph_format.keep_together = True


def screenshot_slot(doc: Document, no: str, title: str, guide: str) -> None:
    """截图占位：答辩前把截图替换进这个灰框（选中框内文字并粘贴图片即可）。"""
    para(doc, f"{no}　{title}", size=12, bold=True, space_before=6, space_after=2)
    t = doc.add_table(rows=1, cols=1)
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    cell = t.rows[0].cells[0]
    cell.width = Cm(14.6)
    shade(cell, "F5F6F8")
    row = t.rows[0]
    trpr = row._tr.get_or_add_trPr()
    height = OxmlElement("w:trHeight")
    height.set(qn("w:val"), str(int(5.4 * 567)))  # 5.4 cm
    height.set(qn("w:hRule"), "atLeast")
    trpr.append(height)
    p = cell.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(60)
    run = p.add_run("【在此插入截图，宽度 14.6 cm】")
    set_run(run, 11)
    para(doc, guide, size=10.5, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=8)


def page_setup(doc: Document) -> None:
    sec = doc.sections[0]
    sec.page_width = Cm(21.59)
    sec.page_height = Cm(27.94)
    sec.left_margin = Cm(3.175)
    sec.right_margin = Cm(3.175)
    sec.top_margin = Cm(2.54)
    sec.bottom_margin = Cm(2.54)

    style = doc.styles["Normal"]
    style.font.name = EN_FONT
    style.font.size = Pt(12)
    style.element.rPr.rFonts.set(qn("w:eastAsia"), CN_BODY)
    style.paragraph_format.space_after = Pt(3)
    style.paragraph_format.line_spacing = 1.0


# ---------------- 正文 ----------------


def build(dest: Path) -> None:
    doc = Document()
    page_setup(doc)

    # —— 模板固定的三行抬头 ——
    para(doc, "计算机与大数据学院实验报告（计算机图形综合实验）", size=16, bold=True,
         align=WD_ALIGN_PARAGRAPH.CENTER, space_after=6)
    para(doc, "姓名：叶凯乐　　学号：102401309　　日期：2026-12-04", size=12,
         align=WD_ALIGN_PARAGRAPH.CENTER, space_after=6)
    para(doc, "综合实验　VIEW：四题材三维场景实时渲染", size=14, bold=True,
         align=WD_ALIGN_PARAGRAPH.CENTER, space_after=10)

    # ============ 一、实验内容 ============
    h1(doc, "一、实验内容")

    para(doc, "1.1 选题背景与目标", size=12, bold=True, space_before=4)
    para(
        doc,
        "本实验自拟题目「VIEW：四题材三维场景实时渲染」。课程要求综合运用建模、纹理、光照、"
        "相机与交互等知识，做一个小论文式的综合实验；我不希望它停留在「几个立方体转一转」的层面，"
        "而是想回答一个更具体的问题：在只有浏览器、没有美术资源、也没有引擎编辑器的条件下，"
        "一名本科生用 React + Three.js 能做出什么水平的实时画面？"
    )
    para(
        doc,
        "因此项目定了四个题材：海洋（焦散、体积光、鱼群聚集）、自然（地形、笔触草地、树冠、云海）、"
        "城市（雨夜街区、室内映射立面、湿地反射、霓虹）、黑洞（史瓦西零测地线光线步进）。"
        "四个场景共用同一个 WebGL 上下文与同一套渲染基础设施，用「博物馆展台」这一统一的空间语言"
        "把差异极大的题材收进同一种构图里，使它们可以并列比较、也可以逐个单独讲解。"
    )
    para(
        doc,
        "四场景之外的工程目标是：效果可解释（每个现象都能追到一段代码）、参数可调（面板与着色器同步）、"
        "性能可测（每帧 draw call / 三角形 / 帧率有探针）、错误可二分（离线校验 + 可视化开关）。"
        "这三条决定了后面所有的架构选择。"
    )

    para(doc, "1.2 实验内容清单", size=12, bold=True, space_before=6)
    bullets(doc, [
        "首页与路由：场景卡片、键盘与鼠标切换、懒加载进入、退出回到首页。",
        "统一视口：全站唯一 Canvas、轨道相机与复位、画质三档（低/中/高）、每帧性能探针。",
        "海洋：fBm 海床与焦散、屏幕空间体积光、Boids 鱼群、逐通道吸收与海水色。",
        "自然：河心线 SDF 地形、笔触化多尺度地面贴图、球法线树冠、GPU 草叶、体积云与水面。",
        "城市：单一路网真源（可导出 2D 规划图）、立面室内映射、湿地平面反射分级、局部假泛光。",
        "黑洞：全屏史瓦西零测地线步进、多重穿盘与光子环、多普勒与引力红移、程序化星空。",
        "参数与交互：四个场景共 50 项参数，面板滑条与数值框双向同步。",
        "自动验收：TypeScript 类型检查、32 个着色器单元的 GLSL 校验、城市几何自检。",
    ])

    para(doc, "1.3 团队分工", size=12, bold=True, space_before=6)
    para(
        doc,
        "本实验为个人项目（课程允许 3–5 人组队，我选择独立完成），因此「团队分工」实际发生在"
        "我与 AI 编程助手之间。为避免把工程带偏，我把职责边界写死如下："
    )
    table(
        doc,
        ["角色", "负责", "不负责"],
        [
            ["本人", "选题与美术方向、参考项目筛选、画面判断与验收、参数最终取值、"
                     "资产生成规则、答辩叙述、报告撰写与版式", "不逐行手写全部着色器"],
            ["AI 助手", "按既定架构实现功能与着色器、跑类型检查与构建自检、维护文档与提交记录、"
                        "整理参考项目拆解", "不替我决定「好不好看」、不擅自扩大范围"],
        ],
        widths=[2.6, 7.0, 5.0],
        caption="表 1-1　人机分工边界",
        size=10.5,
    )
    para(
        doc,
        "这条边界是踩坑之后才确立的：中途有一次我依据一段未经确认的上下文，让 AI 在海洋场景"
        "尚未验收时直接开工自然场景，结果方向与预期不符，只能整体回退。此后固定成规："
        "每个阶段先验收、再决定下一步；范围变更必须由我明确说出。"
    )

    # ============ 二、实验环境与工具 ============
    h1(doc, "二、实验环境与工具")
    bullets(doc, [
        "图形库：Three.js 0.187 + React-Three-Fiber 9.8（WebGL 2，GLSL ES 3.00 由 Three 转译）。",
        "应用框架：React 19.1 + TypeScript 7.0（strict）+ Vite 8.3 + Zustand 5.1；样式为手写 CSS。",
        "运行环境：Windows 11 + Node.js 22 + Chrome / Edge 最新版；开发期用本机 5173 端口热更新。",
        "校验工具：tsc 类型检查、@shaderfrog/glsl-parser 7.0 做 GLSL 语法与维度查询、"
        "自写的城市几何自检脚本（Node 直接跑 TS）。",
        "AI 工具及使用方式：DeepSeek（V4）作为编程助手——我提供需求、判定画面、定参数、"
        "验收结果；它负责实现与文档。全部代码经我阅读、运行与截图验收后才提交。",
    ])
    para(
        doc,
        "依赖版本与构建产物（npm run build 实测）：入口 index 206 KB（gzip 67 KB）、样式 22 KB、"
        "场景装配 317 KB、Three 共享包 921 KB、四个场景分包 100 / 54 / 58 / 15 KB。"
        "首页不下载 Three：Three 只在进入场景时才加载。"
    )
    para(doc, "常用命令（答辩现场演示用）：", size=12, bold=True, space_before=4)
    code(doc, """npm install --cache ./.npm-cache   # 安装依赖（缓存重定向到工程内）
npm run dev                          # 开发服务器 http://127.0.0.1:5173/
npm run check                        # 类型检查 + GLSL 校验 + 城市几何自检
npm run build                        # 生产构建，输出 dist/
npx vite preview --outDir dist       # 预览构建产物""")

    # ============ 三、实验方案与程序设计 ============
    h1(doc, "三、实验方案与程序设计")

    h2(doc, "3.1 实验方案")
    para(doc, "3.1.1 场景脚本", size=12, bold=True, space_before=4)
    para(
        doc,
        "课程要求「脚本描述清晰、步骤明确、事件逻辑严谨」，本项目没有角色与剧情，"
        "因此把「脚本」定义为每个场景的视觉脚本：观众第一眼看到什么、第二眼发现什么、"
        "以及用什么手段把这个顺序做出来。四段脚本如下。"
    )
    bullets(doc, [
        "海洋：第一眼是「通透的蓝绿」与斜射的光柱；第二眼是焦散在海床上的网状光斑与银白鱼群的聚集；"
        "第三眼才能读到远处的体积吸收——越远越偏青，红通道先消失。实现顺序：水色与雾 → 光柱 → 焦散 → 鱼群。",
        "自然：第一眼是饱和的绿地与天空；第二眼是坡上的树冠层次与草叶的倾斜笔触；"
        "第三眼是云海与河面的反射。实现顺序：地形与色板 → 树冠 → 草 → 云与水。",
        "城市：第一眼是湿地面上的霓虹倒影；第二眼是立面窗格里的房间视差；第三眼是车流与雨丝。"
        "实现顺序：路网与建筑体量 → 立面 → 湿地 → 交通与雨 → 灯效果。",
        "黑洞：第一眼是吸积盘的亮环；第二眼是盘绕过黑洞背面形成的第二、第三重像与光子环；"
        "第三眼是星空被引力透镜拉成的弧。实现顺序：轨道积分 → 盘面着色 → 多重穿盘 → 程序化星空。",
    ])

    para(doc, "3.1.2 技术路线与架构", size=12, bold=True, space_before=6)
    para(
        doc,
        "总体采用「一个 Canvas + 四层单向依赖」。app 层负责路由与装配，engine 层提供唯一视口、"
        "相机、展台、光照、后处理与噪声库，scenes 层是四个自包含目录（config.ts 契约 + Scene.tsx 装配 + "
        "components/ + shaders/），中间由 src/types/scene.ts 这一份类型文件约束。规则是："
        "上层可以依赖下层，scenes 之间互不引用，任何场景都不得自建 Canvas 或渲染器。"
    )
    figure(doc, "fig_architecture.png", "图 3-1　分层架构与单向依赖（app → engine ← scenes）")
    para(
        doc,
        "这样做的直接收益在答辩时很容易验证：改一个场景不会影响其他场景；"
        "新增一个场景只需要实现 config.ts + Scene.tsx 两个文件；"
        "首页只读注册表里的元数据，不 import 任何场景代码，因此首屏不含 Three。"
    )

    para(doc, "3.1.3 展台：把不同题材放进同一种构图", size=12, bold=True, space_before=6)
    para(
        doc,
        "四个题材的空间尺度差三个数量级（海底几十米、星系上千光年），直接放在一起无法比较。"
        "我最终选了「博物馆展台」：一块正方体底座 + 一层被底座切开的地形切片，"
        "题材内容按 AUTHORED_HALF 缩放进切片，剖面露出地层。这样每张画面都有统一的「边界」，"
        "观者一眼能看出这是一件被陈列的作品，而不是无限延伸的场景，"
        "也顺便省掉了「远处怎么收尾」这个最耗性能的问题。"
    )
    para(
        doc,
        "尺度基准取单行道路宽 9 单位 ≈ 16 m，即 1 单位 ≈ 1.78 m。城市里的窗格、车、路灯、斑马线"
        "全部由这个基准推导，树木高度则按「大约 6–9 m」反推，避免出现「车比楼宽」这类比例失真。"
    )

    h2(doc, "3.2 程序设计")
    para(doc, "3.2.1 模块与数据流", size=12, bold=True, space_before=4)
    para(
        doc,
        "一次进入场景的数据流是：路由解析 /scene/:id → sceneRegistry 取元数据并获得动态 import 函数 → "
        "SceneView 加载模块、把默认导出交给 Zustand（setSceneComponent(() => mod.default)）→ "
        "SceneViewport 内挂载 <Canvas>，依次渲染 CameraController、MetricsProbe、场景组件、ScenePostFx → "
        "场景组件从 store 读参数，把数值写进材质 uniform。参数的链路刻意做成单向："
        "面板 → store → Scene → uniform，材质只建一次（useMemo），数值变化只同步 uniform，"
        "不重建材质——这条纪律把城市场景从 8 FPS 拉回 60 FPS。"
    )
    para(
        doc,
        "场景内部统一按「配置 → 组件树」组织。以城市为例：roadPlan.ts 是唯一的路网真源，"
        "输出道路/人行道/街区/灯位/建筑体量的坐标；CityGreybox 只负责按规划渲染；"
        "cityMaterials.ts 提供立面与湿地面两种自管材质；CityTraffic/CityRain 负责动效。"
        "这样的好处是同一份规划数据既喂给 3D 渲染，也喂给自检脚本与 2D 规划图导出，"
        "图上对的就是场景里的，不会出现「图对但渲染错」。"
    )

    para(doc, "3.2.2 参数契约与画质档", size=12, bold=True, space_before=6)
    para(
        doc,
        "每个场景的 config.ts 用一张表声明参数（key / label / type / default / min / max / step / group / "
        "description），面板据此自动生成控件，场景从 store 读值写 uniform，文档表格也从它生成。"
        "四个场景当前分别有 17 / 14 / 7 / 12 项参数，覆盖「调得动才讲得清」的效果项："
        "焦散强度与密度、云量、雾浓度、霓虹强度、盘面速度、积分精度等。"
    )
    table(
        doc,
        ["场景", "参数项", "代表参数（默认值）"],
        [
            ["海洋", "17", "焦散强度 0.55、焦散密度 0.22、鱼群数量 44、积分/景深 3.5"],
            ["自然", "14", "云量 0.10、云层高度 10、云层厚度 0.40、植被密度 0.85"],
            ["城市", "7", "霓虹强度 1.1、湿面反射 0.6、雨量 0.30、雾浓度 0.016"],
            ["黑洞", "12", "盘面速度 1、亮度 1.15、闪烁速度 5、积分精度 1"],
        ],
        widths=[2.4, 2.0, 9.8],
        caption="表 3-1　四场景参数规模",
        size=10.5,
    )
    para(
        doc,
        "画质档不是简单加减特效，而是分三层降级：面板参数上限（例如黑洞积分精度 0.4–1.5）、"
        "组件内部的数量档（草 26000 / 18000 / 12000、雨 2200 / 1100 / 700）、"
        "以及整条通道的开关（体积光只在 high 开启、低画质关景深与后处理）。"
    )

    para(doc, "3.2.3 每帧时序", size=12, bold=True, space_before=6)
    figure(doc, "fig_frame.png", "图 3-2　每帧渲染时序与画质档影响面")

    h2(doc, "3.3 独立构思部分 / AI 辅助部分")
    para(
        doc,
        "按模板要求，把「我独立构思」与「AI 辅助」分开记录。独立构思指方向、判据与最终取舍；"
        "AI 辅助指实现、排错与文档。下面按迭代顺序列出关键提示词与我的处理，"
        "这也是本项目真正的开发记录。"
    )

    h3(doc, "第一次迭代：骨架与「黑屏」")
    bullets(doc, [
        "AI 辅助提示词：「用 React + R3F 搭四场景骨架，一个 Canvas、场景按需加载」。",
        "AI 输出：路由 + sceneRegistry + setSceneComponent 装配。",
        "本人操作：运行后发现进入场景全黑、返回首页也黑。",
        "排查：控制台报 Cannot destructure property 'active' of 'object null'，逐行指向场景组件签名。",
        "修改：把 setSceneComponent(mod.default) 改为 setSceneComponent(() => mod.default)——"
        "React 把函数参数当 updater 调用，传进去的是 null。这类错误 TS 拦不住。",
    ])

    h3(doc, "第二次迭代：城市白屏与 MSAA + Bloom")
    bullets(doc, [
        "AI 辅助提示词：「城市整屏纯白/纯黑交替，帮我二分」。",
        "AI 输出：把后处理拆成 ?fx=off|bloom|msaa 等开关，逐层剥离。",
        "本人操作：按开关组合回报结果——只留 Bloom 正常、Bloom+MSAA 纯黑。",
        "修改：EffectComposer 的 multisampling 恒为 0，抗锯齿交给渲染器自身；"
        "后期再补 SMAA。这条经验后来写成文档里的「白屏三分法」。",
    ])

    h3(doc, "第三次迭代：丁达尔「开了和没开一样」")
    bullets(doc, [
        "AI 辅助提示词：「屏幕空间体积光已经写了，为什么 high 档看不到」。",
        "AI 输出：片元循环用 MARCH_STEPS 宏，但 ShaderMaterial 从未注入 defines。",
        "本人操作：确认整条 pass 编译失败、被静默跳过（黑屏 + 帧率反升是可靠指纹）。",
        "修改：defines 注入 28 / 16 步；同时用深度重建世界坐标，把光柱裁在水面以下，"
        "并给光源 UV 做越界钳制，否则太阳出画时整屏归零。",
    ])

    h3(doc, "第四次迭代：海面变成「放射线圆盘」")
    bullets(doc, [
        "AI 辅助提示词：「为了消掉水面直边，把 PlaneGeometry 换成了 CircleGeometry」。",
        "AI 输出：确实消掉了直边，但波纹全部消失。",
        "本人操作：截图回报「整块面被拉成放射状条纹」。",
        "修改：CircleGeometry 只有中心 + 一圈边缘点、没有径向细分；回退 PlaneGeometry(160×160)，"
        "改用 vRadial = length(xz)/radius + 径向淡出得到圆形轮廓。教训：换 primitive 前先确认它有网格细分。",
    ])

    h3(doc, "第五次迭代：整场发白与「把后处理关掉」")
    bullets(doc, [
        "AI 辅助提示词：「模型全白了，8 FPS、DRAW 562」。",
        "AI 输出：怀疑全局光照被烘成白色。",
        "本人操作：用「不吃 IBL 的青色轨道仍然正常」反推出问题在环境贴图；"
        "定位到一次性 CubeCamera 捕获把白帧烘进 scene.environment，改为默认关闭。",
        "修改：同时审计所有加法混合面的「峰值 × 面积」，把大面积自发光压到阈值之下；"
        "全屏 Bloom 彻底关闭，改为在光源处贴加法光晕的「假泛光」。",
    ])

    para(
        doc,
        "五轮迭代之后形成了稳定性纪律：每改一类效果就跑 npm run check + build + 提交；"
        "所有可视化开关（?deco / ?hide / ?facade=basic）在定位完成后立即删除，不留调试代码进答辩版本。"
    )

    # ============ 四、实验结果与分析 ============
    h1(doc, "四、实验结果与分析")

    h2(doc, "4.1 功能说明、操作说明")
    bullets(doc, [
        "首页：四张场景卡片（缩略图 + 标题），←/→ 切换、回车进入，也可鼠标点击。",
        "场景内：左键拖动旋转、滚轮缩放、中键或右键拖动平移、R 复位视角（瞬移而非缓动）。",
        "D 打开/关闭右侧参数面板；Q 或右上角「低/中/高」切换画质档；左上角返回首页。",
        "参数面板按语义分组（海洋：鱼群/水体/焦散/海面/光束/植被/颗粒/画面），"
        "滑条与右侧数值框双向同步，可键盘微调。",
        "每帧探针显示 FPS / DRAW / TRI，随画质档与相机移动实时变化，答辩时可直接指着数字讲性能。",
    ])

    h2(doc, "4.2 核心代码说明")
    para(doc, "以下按「一个效果 = 一段可解释的代码」列出关键实现（完整代码见工程包 src/）：", space_before=2)
    bullets(doc, [
        "材质补丁注入：不重写 Three 的 PBR，而是 material.onBeforeCompile 里替换 "
        "#include <color_fragment> / <roughnessmap_fragment> / <emissivemap_fragment> 等锚点，"
        "保留引擎的光照与阴影，只加自己的效果；改完必须 bump customProgramCacheKey，"
        "否则热更新会继续跑旧程序。",
        "噪声库：src/engine/shaders/noise.ts 用 hash 构造 value noise / fBm / 旋转矩阵，"
        "所有程序化贴图与扰动共用一套，避免四处复制噪声函数。",
        "海洋焦散：世界坐标 fBm 的梯度网格 + 两层不同速度叠加，乘到 diffuse 上；"
        "近处加 headroom 抑制（反照率越亮叠加越少），解决「近景发红」。",
        "屏幕空间体积光：半分辨率深度 pass → 每像素沿光源方向 28/16 步累积 → 用深度重建世界坐标，"
        "世界高度高于水面则直接丢弃。",
        "Boids 鱼群：分离/对齐/聚合三项加权 + 椭圆巡游点 + 个体漫游 + 边界软推力，"
        "写入 InstancedMesh 矩阵；参数化数量与散布，low 档降数量不降行为。",
        "自然地形：河心线 → SDF → 两侧独立地形（远山脊 / 近冲积平原）→ 河道最后下切；"
        "岸线用连续曲线 + 过渡带噪声，避免「台阶」。",
        "笔触地面：程序化 CanvasTexture 存亮度调子（R 通道），地形按世界坐标多尺度采样"
        "（0.055 / 0.21 / 0.85），近处是笔触、远处融成色块。",
        "树冠着色：叶卡团簇 + 球法线 aBall 近似整团受光，四段色阶 + 逆光透射，"
        "fwidth 抗锯齿，远处抬高阈值避免闪烁。",
        "城市立面室内映射：片元里把视线与窗后 0.9 单位深的盒子求交，按交点画后墙、天花板、"
        "地板与家具色块，产生视差；窗格按米制自动取整列，整层成组亮灯。",
        "湿地反射：Reflector 镜像相机渲一遍 → 在水面 shader 里按「干湿」做模糊分级"
        "（水洼近镜面、湿沥青纵向拉长），并把贴地的加法图层从镜像 pass 中排除，"
        "否则会被反射成彩色碎斑。",
        "黑洞：屏幕每像素反解世界射线，在史瓦西度规下用速度 Verlet 积分 a = −1.5·rs·h²·r/|r|⁵，"
        "步长随 r² 自适应；穿盘按 y 变号插值交点、多次穿盘按透射率累积；"
        "盘面按开普勒速度做相对论多普勒增亮，背景星空同样被透镜拉弯。",
    ])

    h2(doc, "4.3 实验结果说明（截图）")
    para(
        doc,
        "下列 8 张截图对应答辩演示顺序，每张都标注了机位、参数与「要讲清的点」。"
        "本次提交的 docx 中保留了插图位，答辩前把截图替换进灰框即可（图片宽度 14.6 cm）。"
    )
    screenshot_slot(doc, "图 4-1", "海洋：默认机位（high）",
                    "要点：焦散光网、光柱收敛、鱼群聚集、远处逐通道吸收（越远越青）。")
    screenshot_slot(doc, "图 4-2", "海洋：贴近海床俯视（焦散强度 0.55 / 密度 0.30）",
                    "要点：焦散高频细节与「近处不过曝」的 headroom 处理。")
    screenshot_slot(doc, "图 4-3", "自然：默认机位（云量 0.35 / 云层高度 10）",
                    "要点：笔触地形、树冠色阶、草的倾斜笔触、云层切平的云底。")
    screenshot_slot(doc, "图 4-4", "城市：默认机位（霓虹 1.1 / 雨 0.3）",
                    "要点：立面室内映射的视差、湿地反射分级、路灯与灯箱的假泛光。")
    screenshot_slot(doc, "图 4-5", "黑洞：默认机位（积分精度 1.0 / 盘面亮度 1.15）",
                    "要点：多重穿盘形成的第二重像与光子环、多普勒增亮、被透镜的星空。")
    screenshot_slot(doc, "图 4-6", "任一场景：参数面板",
                    "要点：参数分组、滑条与数值框同步、画质档切换对画面的影响。")

    fig_layers = ASSETS / "fig_layers.png"
    if fig_layers.exists():
        figure(doc, "fig_layers.png", "图 4-7　四个场景的画面构成（由下到上：统一展台 → 场景内容 → 特效）")

    h2(doc, "4.4 性能与自动验收数据")
    table(
        doc,
        ["场景", "draw call（中画质）", "三角形", "主要成本来源"],
        [
            ["海洋", "120", "≈24 万", "焦散着色 + 屏幕空间体积光 + 半分辨率深度"],
            ["自然", "50", "≈41 万", "26000 株草叶（单次 instanced 绘制）+ 树冠叶卡"],
            ["城市", "162", "≈2.4 万", "立面材质分段 + 灯箱/屏幕/轨道等加法面"],
            ["黑洞", "12", "2", "全屏 raymarch，按画质档 28 / 16 步"],
        ],
        widths=[2.2, 3.6, 2.6, 6.0],
        caption="表 4-1　四场景复杂度实测（本机 Chrome，1280×720 窗口）",
        size=10.5,
    )
    figure(doc, "fig_perf.png", "图 4-8　首屏体积（左）与四场景分包体积（右）", width_cm=12.6)
    bullets(doc, [
        "npm run check：TypeScript 严格模式 0 错误；GLSL 校验覆盖 32 个着色器单元，0 问题；"
        "城市几何自检断言「建筑不穿模、不穿地、道路闭合」并导出 2D 规划图。",
        "npm run build：入口 206 KB（gzip 67 KB），首页不含 Three；四场景按需加载。",
        "首屏体积从 1.17 MB 降到 206 KB，靠的是调整模块边界（懒加载 + 拆掉 config 对 roadPlan 的依赖 + "
        "删除手写 manualChunks），而不是压缩代码。",
    ])

    # ============ 五、实验心得 ============
    h1(doc, "五、实验心得（自我评价）与建议")
    para(
        doc,
        "这次实验最大的收获不是某个具体效果，而是把「图形学原理」落成「可交付工程」的整套方法："
        "怎么定性能预算、怎么组织参数、效果反复时怎么二分定位、以及什么时候该放弃一条技术路线。"
        "举两个具体的例子：全屏 Bloom 我试了三次、阈值抬到 2.2 仍然整屏发白，最后判定它不适合"
        "这套自发光材质，改用局部假泛光——这不是妥协，而是认清了「后处理的亮度预算必须能被估算」。"
        "另一个是每次事故之后都补一条校验：CircleGeometry 事件之后，我给几何自检加了「面片必须有网格细分」"
        "的检查项；CubeCamera 事件之后，环境捕获默认关闭并写进文档。"
    )
    para(
        doc,
        "不足之处也很明确：第一，四场景的完成度不齐，海洋与城市的细节明显多于自然；"
        "第二，城市与自然的风格尚未真正统一（一个写实霓虹、一个高饱和插画），并置时仍有割裂；"
        "第三，所有画面细节都是程序化生成的，缺少真实扫描材质，近看仍能看出「算出来的」痕迹；"
        "第四，GLSL 校验只到语法与维度启发式，还没有接入 glslang 做真正的语义编译。"
    )
    para(
        doc,
        "如果继续做，我会沿三条线推进：资产管线（把外部模型按面数/贴图/材质规范接入，替换占位几何）、"
        "渲染技术（屏幕空间反射、体积雾、GPU 相机跟随草环、时间性抗锯齿）、"
        "工程化（glslang 语义编译、帧时间预算回归、移动端降级）。建议课程在实验要求里明确"
        "「性能预算」与「截图验收清单」，学生更容易在效果与可交付之间找到平衡。"
    )

    # 页脚页码
    sec = doc.sections[0]
    footer_p = sec.footer.paragraphs[0]
    footer_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = footer_p.add_run()
    set_run(run, 10.5)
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

    dest.parent.mkdir(parents=True, exist_ok=True)
    doc.save(str(dest))
    print(f"written: {dest}")
    print(f"paragraphs: {len(doc.paragraphs)}, tables: {len(doc.tables)}")


if __name__ == "__main__":
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "计算机图形综合实验报告（题目自选）.docx"
    build(out)
