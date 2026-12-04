"""按课程原模板格式生成《计算机图形综合实验报告》（精炼版·开发者视角）。

版式对齐课程历史模板（实验三报告）：Letter 21.59×27.94 cm、页边距
左右 3.175 / 上下 2.54 cm、三行居中抬头、一级标题 14pt 加粗、
二级 12pt 加粗、正文 12pt 段后 3pt、列表用 List Bullet/Number、代码 10.5pt。

用法：python report/build_report_v3.py [输出路径]
"""
from __future__ import annotations

import sys
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Inches, Pt

ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "assets"

CN_BODY = "宋体"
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


def para(doc, text="", size=12, bold=False, align=None, space_after=3, space_before=0,
         style=None, cn=CN_BODY, first_line=None):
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
        set_run(p.add_run(text), size, bold, cn=cn)
    return p


def h1(doc, text):
    para(doc, text, 14, True, space_before=10, space_after=5)


def h2(doc, text):
    para(doc, text, 12, True, space_before=6, space_after=3)


def bullets(doc, items, numbered=False):
    for text in items:
        p = doc.add_paragraph(style="List Number" if numbered else "List Bullet")
        p.paragraph_format.space_after = Pt(2)
        p.paragraph_format.line_spacing = 1.0
        set_run(p.add_run(text), 12)


def code(doc, text, size=10.5):
    for line in text.rstrip("\n").split("\n"):
        p = doc.add_paragraph()
        pf = p.paragraph_format
        pf.space_after = Pt(0)
        pf.space_before = Pt(0)
        pf.line_spacing = 1.0
        pf.left_indent = Inches(0.21)
        set_run(p.add_run(line if line else " "), size, cn=CN_BODY, en="Consolas")


def shade(cell, color):
    tcpr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), color)
    tcpr.append(shd)


def table(doc, header, rows, widths=None, caption=None, size=10.5):
    if caption:
        para(doc, caption, 10.5, align=WD_ALIGN_PARAGRAPH.CENTER, space_before=4, space_after=2)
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
        set_run(p.add_run(text), size, True)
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
            set_run(p.add_run(text), size)

    if widths:
        for i, w in enumerate(widths):
            t.columns[i].width = Cm(w)
            for row in t.rows:
                row.cells[i].width = Cm(w)
    para(doc, "", 6, space_after=2)


def figure(doc, name, caption, width_cm=14.4):
    path = ASSETS / name
    if not path.exists():
        return
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(2)
    p.add_run().add_picture(str(path), width=Cm(width_cm))
    p.paragraph_format.keep_with_next = True
    cap = para(doc, caption, 10.5, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=6)
    cap.paragraph_format.keep_together = True


def shot(doc, no, title, guide, height_cm=4.6):
    para(doc, f"{no}　{title}", 12, True, space_before=6, space_after=2)
    t = doc.add_table(rows=1, cols=1)
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    cell = t.rows[0].cells[0]
    cell.width = Cm(14.4)
    shade(cell, "F5F6F8")
    trpr = t.rows[0]._tr.get_or_add_trPr()
    h = OxmlElement("w:trHeight")
    h.set(qn("w:val"), str(int(height_cm * 567)))
    h.set(qn("w:hRule"), "atLeast")
    trpr.append(h)
    p = cell.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(int(height_cm * 8))
    set_run(p.add_run("【插入截图，宽 14.4 cm】"), 10.5)
    para(doc, guide, 10.5, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=6)


def page_setup(doc):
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

    para(doc, "计算机与大数据学院实验报告（计算机图形综合实验）", 16, True,
         align=WD_ALIGN_PARAGRAPH.CENTER, space_after=6)
    para(doc, "姓名：叶凯乐　　学号：102401309　　日期：2026-12-04", 12,
         align=WD_ALIGN_PARAGRAPH.CENTER, space_after=6)
    para(doc, "综合实验　VIEW：四题材三维场景实时渲染", 14, True,
         align=WD_ALIGN_PARAGRAPH.CENTER, space_after=10)

    # ============ 一 ============
    h1(doc, "一、实验内容")
    para(doc, "1.1 选题与目标", 12, True, space_before=4)
    para(doc, "题目「VIEW：四题材三维场景实时渲染」。目标是在浏览器端、零外部美术资源的约束下，"
              "用 React + Three.js 做出四个可交互、可讲清原理、可量性能的实时场景："
              "海洋（焦散、屏幕空间体积光、Boids 鱼群）、自然（SDF 地形、笔触地面、球法线树冠、云水）、"
              "城市（路网单一真源、立面室内映射、湿地反射、霓虹夜景）、黑洞（史瓦西零测地线光线步进）。")
    para(doc, "四个场景共用一套渲染基础设施，用「博物馆展台」统一空间语言：正方体底座 + 被切开的地形切片，"
              "内容按编排尺寸缩放进切片。这样既解决「尺度差三个数量级没法并列」的问题，"
              "也顺便消掉了无限场景最耗性能的远景收尾。尺度基准取单行道路宽 9 单位 ≈ 16 m，"
              "即 1 单位 ≈ 1.78 m，建筑窗格、车辆、路灯、斑马线全部由它推导。")

    para(doc, "1.2 内容清单", 12, True, space_before=6)
    table(doc,
          ["模块", "内容"],
          [
              ["外壳", "首页卡片与键盘导航、Hash/History 路由、场景懒加载、统一 HUD、画质三档、每帧性能探针"],
              ["海洋", "fBm 海床、世界坐标焦散、半分辨率屏幕空间体积光、Boids 聚集鱼群、逐通道吸收"],
              ["自然", "河心线 SDF 地形、笔触化多尺度地面、叶卡树冠（球法线着色）、GPU 草叶、体积云与水面"],
              ["城市", "规划层单一真源（附 2D 规划图导出）、立面 interior mapping、湿地反射分级、局部假泛光、雨与车流"],
              ["黑洞", "全屏零测地线步进、多重穿盘与光子环、多普勒增亮、程序化星空与星云"],
              ["工程", "参数契约（4 场景 50 项）、GLSL 离线校验（32 单元）、城市几何自检、按需分包"],
          ],
          widths=[2.2, 12.2], caption="表 1-1　实验内容", size=10.5)

    para(doc, "1.3 团队分工", 12, True, space_before=6)
    para(doc, "个人项目（课程允许 3–5 人组队，本人独立完成），协作对象为 AI 编程助手。"
              "边界是踩坑后确立的：中途曾因一段未经确认的上下文让 AI 越过验收直接开工下一场景，"
              "只能整体回退，此后固定为「每阶段先验收、再定下一步，范围变更由本人明确下达」。")
    table(doc,
          ["角色", "负责", "不负责"],
          [
              ["本人", "选题与美术方向、参考项目筛选与拆解、画面判断与验收、参数定格、资产生成规则、报告与答辩",
               "不逐行手写全部着色器"],
              ["AI 助手", "按既定架构实现功能与着色器、跑类型检查与自检、维护文档与提交记录",
               "不决定「好不好看」、不自行扩大范围"],
          ],
          widths=[2.4, 8.6, 3.4], caption="表 1-2　人机分工", size=10.5)

    # ============ 二 ============
    h1(doc, "二、实验环境与工具")
    bullets(doc, [
        "渲染：Three.js 0.187 + React-Three-Fiber 9.8（WebGL2）。",
        "应用：React 19.1 + TypeScript 7.0（strict）+ Vite 8.3 + Zustand 5.1，样式手写 CSS。",
        "环境：Windows 11 + Node.js 22 + Chrome/Edge（开发期为 5173 端口热更新）。",
        "自建校验：tsc 严格类型检查、@shaderfrog/glsl-parser 做的 GLSL 语法/维度校验、"
        "Node 直跑 TS 的城市几何自检（断言建筑不穿模、不穿地、道路闭合，并导出规划图）。",
        "AI 工具：DeepSeek 作为编程助手；全部代码经本人阅读、运行、截图验收后才提交。",
    ])
    code(doc, """npm install          # 安装依赖
npm run dev          # 开发服务器 http://127.0.0.1:5173/
npm run check        # 类型检查 + GLSL 校验 + 城市几何自检
npm run build        # 生产构建（dist/）""")
    para(doc, "构建产物：入口 206 KB（gzip 67 KB）、样式 22 KB、场景装配 317 KB、"
              "Three 共享包 921 KB、四场景分包 100/54/58/15 KB；首页不加载 Three。")

    # ============ 三 ============
    h1(doc, "三、实验方案与程序设计")

    h2(doc, "3.1 实验方案")
    para(doc, "3.1.1 场景脚本", 12, True, space_before=4)
    para(doc, "课程要求「脚本描述清晰」。本项目没有角色与剧情，因此把脚本定义为每个场景的观察顺序——"
              "先看什么、再看什么、用什么手段保证这个顺序，实现顺序与观察顺序一致。")
    table(doc,
          ["场景", "第一眼", "第二眼", "第三眼", "实现顺序"],
          [
              ["海洋", "通透的蓝绿", "焦散光网、鱼群聚集", "远处越远越青（红先消失）", "水色雾 → 光柱 → 焦散 → 鱼群"],
              ["自然", "高饱和绿地与天", "树冠层次、草的倾斜笔触", "云海与河面反射", "地形色板 → 树冠 → 草 → 云水"],
              ["城市", "湿地上的霓虹倒影", "立面窗内的房间视差", "车流与雨丝", "路网体量 → 立面 → 湿地 → 交通雨"],
              ["黑洞", "吸积盘亮环", "第二重像与光子环", "星空被透镜拉弯", "轨道积分 → 盘面 → 多重穿盘 → 星空"],
          ],
          widths=[1.8, 3.2, 3.6, 3.2, 3.6], caption="表 3-1　四场景视觉脚本", size=10)

    para(doc, "3.1.2 架构", 12, True, space_before=6)
    para(doc, "四层单向依赖：app（路由与装配）→ engine（唯一 Canvas、相机、展台、光照、后处理、噪声库）"
              "← scenes（四个自包含目录，config.ts 契约 + Scene.tsx 装配 + components/ + shaders/），"
              "中间由 src/types/scene.ts 一份文件约束。硬约束是「任何场景不得自建 Canvas/渲染器，"
              "跨场景复用一律下沉到 engine」。新增场景只需实现 config.ts 与 Scene.tsx 两个文件；"
              "首页只读注册表元数据，因此首屏不含 Three。")
    figure(doc, "fig_architecture.png", "图 3-1　分层架构与单向依赖")

    para(doc, "3.2 程序设计", 12, True, space_before=6)
    para(doc, "3.2.1 数据流", 12, True, space_before=4)
    para(doc, "进入场景：路由解析 /scene/:id → 注册表给出元数据与动态 import → SceneView 加载模块并把默认导出"
              "交给 store（setSceneComponent(() => mod.default)）→ SceneViewport 挂载 Canvas，"
              "依次渲染 CameraController、MetricsProbe、场景、ScenePostFx。")
    para(doc, "参数链路刻意做成单向：面板 → store → Scene → uniform。材质只建一次（useMemo），"
              "数值变化只同步 uniform，不重建材质——这条纪律把城市场景从 8 FPS 拉回 60 FPS 量级。")
    para(doc, "场景内部统一「配置 → 组件树」。以城市为例：roadPlan.ts 是唯一真源，输出道路、街区、灯位、"
              "建筑体量；CityGreybox 只负责按规划渲染；cityMaterials.ts 提供立面与湿地面两类自管材质。"
              "同一份规划数据既喂渲染，也喂自检脚本与 2D 规划图导出，杜绝「图对但渲染错」。")

    para(doc, "3.2.2 参数契约与画质档", 12, True, space_before=6)
    para(doc, "每个场景 config.ts 用一张表声明参数（key/label/type/default/min/max/step/group/description），"
              "面板据此生成控件，场景从 store 读值写 uniform，文档表格也从它生成。"
              "四场景分别 17/14/7/12 项参数。画质档分三层降级：参数上限、组件内数量档、整条通道开关"
              "（体积光仅 high、低画质关景深与后处理）。")
    figure(doc, "fig_frame.png", "图 3-2　每帧时序与画质档影响面")

    para(doc, "3.3 独立构思部分 / AI 辅助部分", 12, True, space_before=6)
    para(doc, "按模板要求分开记录。下表是五轮有代表性的迭代：现象、根因、修改。"
              "共同规律是——WebGL 的失败模式高度非局部，报错信息比猜测值钱，"
              "所以每次事故之后都补一条可二分的手段或一条校验。")
    table(doc,
          ["#", "现象", "根因", "修改"],
          [
              ["1", "进入场景全黑，返回首页也黑", "setState 传函数当 updater，React 以 null 调用组件",
               "setSceneComponent(() => mod.default)"],
              ["2", "城市整屏纯白/纯黑交替", "EffectComposer 的 multisampling 与 Bloom 半浮点 RT 组合",
               "multisampling 恒 0，抗锯齿交给渲染器"],
              ["3", "丁达尔 high/medium 无差别", "片元循环用 MARCH_STEPS，但从未注入 defines，整条 pass 编译失败",
               "defines 注入 28/16 步 + 深度重建世界坐标做水面裁剪"],
              ["4", "海面被拉成放射线", "CircleGeometry 只有中心与边缘两圈顶点，无径向细分",
               "回退 PlaneGeometry(160×160)，用 vRadial + 径向淡出做圆形轮廓"],
              ["5", "整场发白、8 FPS", "一次性 CubeCamera 把白帧烘进 scene.environment（PBR 全亮）",
               "环境捕获默认关闭；改用光源处加法光晕的局部泛光"],
          ],
          widths=[0.9, 4.4, 5.6, 5.5], caption="表 3-2　五轮代表性迭代", size=10)

    # ============ 四 ============
    h1(doc, "四、实验结果与分析")

    h2(doc, "4.1 功能说明、操作说明")
    table(doc,
          ["操作", "作用"],
          [
              ["左键拖动 / 滚轮 / 中键或右键拖动", "旋转 / 缩放 / 平移"],
              ["R", "复位视角（瞬移，不做缓动）"],
              ["D", "打开或关闭右侧参数面板"],
              ["Q 或右上角「低/中/高」", "切换画质档"],
              ["首页 ← → / 回车", "切换场景卡片 / 进入场景"],
          ],
          widths=[7.0, 7.4], caption="表 4-1　交互操作", size=10.5)
    para(doc, "参数面板按语义分组（海洋：鱼群/水体/焦散/海面/光束/植被/颗粒/画面），"
              "滑条与数值框双向同步；每帧探针显示 FPS / DRAW / TRI，可随画质档与机位实时对比。")

    h2(doc, "4.2 核心代码说明")
    bullets(doc, [
        "材质补丁注入：不重写 PBR，而在 onBeforeCompile 里替换 #include 锚点（color/roughness/emissive），"
        "保留引擎光照与阴影；改着色器必须 bump customProgramCacheKey，否则热更新继续跑旧程序。",
        "噪声库：engine/shaders/noise.ts 统一 hash、value noise、fBm 与旋转矩阵，所有程序化贴图共用。",
        "焦散：世界坐标 fBm 的梯度网格，两层不同速度叠加乘到 diffuse；近处按反照率加 headroom 抑制过曝。",
        "体积光：半分辨率深度 pass，每像素沿光源方向 28/16 步累积；用深度重建世界坐标，高于水面直接丢弃；"
        "光源 UV 越界钳制，避免太阳出画时整屏归零。",
        "鱼群：分离/对齐/聚合加权 + 椭圆巡游点 + 个体漫游 + 边界软推力，写 InstancedMesh 矩阵。",
        "地形：河心线 → SDF → 两侧独立地貌（远山脊 / 近冲积平原）→ 河道最后下切，岸线用连续曲线避免台阶。",
        "笔触地面：程序化 CanvasTexture 存亮度调子（R 通道），按世界坐标 0.055/0.21/0.85 三尺度采样。",
        "树冠：叶卡团簇 + 球法线 aBall 近似整团受光，四段色阶 + 逆光透射，fwidth 抗锯齿、远处抬阈值。",
        "立面室内映射：视线与窗后 0.9 单位深盒求交，按交点画后墙/天花/地板与家具色块，产生视差；"
        "窗格按米制取整列、整层成组亮灯、远景混平均亮度。",
        "湿地反射：Reflector 镜像渲一遍，再按干湿做模糊分级（水洼近镜面、湿沥青纵向拉长）；"
        "贴地加法图层从镜像 pass 排除，否则反射成彩色碎斑。",
        "黑洞：屏幕每像素反解世界射线，用速度 Verlet 积分 a = −1.5·rs·h²·r/|r|⁵，步长随 r² 自适应；"
        "穿盘按 y 变号插值交点，多次穿盘按透射率累积；盘面按开普勒速度做多普勒增亮。",
    ])

    h2(doc, "4.3 实验结果说明（截图）")
    para(doc, "下列六张截图对应演示顺序，每张标注机位、参数与要说明的实现点。"
              "（括号内为答辩前需替换的插图位。）", space_after=4)
    shot(doc, "图 4-1", "海洋：默认机位（high）", "焦散光网、光柱收敛、鱼群聚集、远处逐通道吸收。")
    shot(doc, "图 4-2", "海洋：贴近海床俯视（焦散强度 0.55 / 密度 0.30）", "焦散高频细节与近处 headroom 抑制。")
    shot(doc, "图 4-3", "自然：默认机位（云量 0.35 / 云层高度 10）", "笔触地形、树冠色阶、草的倾斜笔触、切平的云底。")
    shot(doc, "图 4-4", "城市：默认机位（霓虹 1.1 / 雨 0.3）", "立面室内映射视差、湿地反射分级、路灯与灯箱泛光。")
    shot(doc, "图 4-5", "黑洞：默认机位（积分精度 1.0 / 盘面亮度 1.15）", "多重穿盘形成的第二重像与光子环、多普勒增亮。")
    shot(doc, "图 4-6", "任一场景：参数面板", "参数分组、滑条与数值框同步、画质档对画面的影响。")

    figure(doc, "fig_layers.png", "图 4-7　四个场景的画面构成（展台 → 场景内容 → 特效）")

    h2(doc, "4.4 性能与自动验收")
    table(doc,
          ["场景", "DRAW（中画质）", "三角形", "主要成本"],
          [
              ["海洋", "120", "≈24 万", "焦散着色 + 体积光 + 半分辨率深度"],
              ["自然", "50", "≈41 万", "26000 株草叶（单次 instanced）+ 树冠叶卡"],
              ["城市", "162", "≈2.4 万", "立面分段材质 + 灯箱/屏幕/轨道等加法面"],
              ["黑洞", "12", "2", "全屏 raymarch，按档 28/16 步"],
          ],
          widths=[2.0, 3.4, 2.6, 6.4], caption="表 4-2　复杂度实测（本机 Chrome，1280×720）", size=10)
    figure(doc, "fig_perf.png", "图 4-8　首屏体积（左）与场景分包体积（右）", width_cm=12.2)
    bullets(doc, [
        "npm run check：TypeScript 严格模式 0 错误；GLSL 32 个单元 0 问题；城市几何自检通过并导出规划图。",
        "npm run build：入口 206 KB（gzip 67 KB），四场景按需加载。",
        "首屏从 1.17 MB 降到 206 KB，靠调整模块边界（懒加载 + 断开 config→roadPlan 依赖 + 删手写 manualChunks），"
        "不是压缩代码。",
    ])

    # ============ 五 ============
    h1(doc, "五、实验心得（自我评价）与建议")
    para(doc, "这次实验真正的收获不是某个效果，而是把图形学原理落成可交付工程的整套方法："
              "定性能预算、组织参数、效果反复时二分定位、以及判断什么时候该放弃一条技术路线。"
              "全屏 Bloom 我试了三次、阈值抬到 2.2 仍整屏发白，最后判定它不适合这套自发光材质，"
              "改为局部加法光晕——这不是妥协，而是认清「后处理的亮度预算必须能被估算」。"
              "每次事故之后都补一条校验：CircleGeometry 之后给自检加「面片必须有网格细分」，"
              "CubeCamera 之后把环境捕获默认关闭并写进文档。")
    para(doc, "不足：四个场景完成度不齐（海洋与城市细节多于自然）；城市写实霓虹与自然高饱和插画两种风格"
              "并置仍有割裂；全部细节程序化生成，近看有「算出来的」痕迹；GLSL 校验只到语法与维度启发式，"
              "尚未接入 glslang 语义编译。后续三条线：资产管线（外部模型按面数/贴图/材质规范接入并替换占位几何）、"
              "渲染技术（SSR、体积雾、GPU 相机跟随草环、时间性抗锯齿）、工程化（glslang 语义编译、"
              "帧时间预算回归、移动端降级）。")
    para(doc, "建议课程在实验要求中明确「性能预算」与「截图验收清单」，学生更容易在效果与可交付之间取得平衡。")

    # 页脚页码
    footer_p = doc.sections[0].footer.paragraphs[0]
    footer_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = footer_p.add_run()
    set_run(run, 10.5)
    begin = OxmlElement("w:fldChar")
    begin.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = "PAGE"
    end = OxmlElement("w:fldChar")
    end.set(qn("w:fldCharType"), "end")
    run._r.append(begin)
    run._r.append(instr)
    run._r.append(end)

    dest.parent.mkdir(parents=True, exist_ok=True)
    doc.save(str(dest))
    print(f"written: {dest}")
    print(f"paragraphs: {len(doc.paragraphs)}, tables: {len(doc.tables)}")


if __name__ == "__main__":
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "计算机图形综合实验报告（题目自选）.docx"
    build(out)
