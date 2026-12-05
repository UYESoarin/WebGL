# -*- coding: utf-8 -*-
"""生成本周（2026-12-01 ~ 12-05）周报：Markdown 存档 + DOCX 交付。

用法：python report/make_weekly.py
产物：docs/WEEKLY_2026-12-05.md、桌面 102401309叶凯乐-图形学综合作业周报-第3周.docx
"""
import io
import os
from pathlib import Path

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

ROOT = Path(__file__).resolve().parent.parent
DESK = Path(r"C:\Users\叶凯乐\Desktop\Tempwork")
CN = "宋体"
CN_HEAD = "黑体"

WEEK = "2026-12-01 — 2026-12-05"

DONE = [
    ("R3 参考驱动的效果移植（自然 / 城市 / 海洋 / 黑洞）",
     "对照 MOTHLIGHT、Painted Valley、Petalwake 的源码，落地笔触地面、球法线树冠、相机跟随草环的取色策略、"
     "城市内景立面（interior mapping）与湿地反射分级；自然场景统一到同一套色板与雾/光模型。"),
    ("场景收尾与风格统一",
     "自然：河岸曲线化、山体两色化、草叶收细、树冠放大并加逆光、展台剖面改土壤色；"
     "城市：车流/路灯/交通灯尺链重建、底层店铺与开合门、局部假泛光替代全屏 Bloom；"
     "海洋：鱼群 Boids 与银白体色、焦散与丁达尔（含水面裁剪、深度 LinearFilter）、逐通道吸收；"
     "黑洞：星点密度/闪烁参数化、星云团块化。"),
    ("踩坑与修复（代表性 6 条）",
     "① 立面整面墙无窗：BoxGeometry 顶点带绝对坐标 → 顶点归心；② 整场发白：SceneProbe 一次性"
     "捕获把白值烘进 IBL → 默认关闭；③ 大面积自发光越过阈值 → 加法面亮度预算 + 钳位放到补丁末尾；"
     "④ 海面放射条纹：CircleGeometry 无径向细分 → 回到 PlaneGeometry + 径向淡出；"
     "⑤ 丁达尔 high/medium 无差别：片元用了未注入的宏 → defines 注入；⑥ 删了积水仍有水洼："
     "改 shader 未 bump customProgramCacheKey。"),
    ("工程与性能",
     "首屏体积 1.17 MB → 206 KB（懒加载 SceneView/HeroPlanet、解耦 config 对 roadPlan 的依赖、"
     "移除手写 manualChunks）；新增 GLSL 离线校验（32 个单元 0 问题）与城市路网几何自检；"
     "四场景 draw call 实测 120 / 50 / 162 / 12。"),
    ("项目收尾与交付物",
     "场景更名为 海洋/自然/城市/黑洞；删除调试开关与临时文件；文档重组为 docs/{ARCHITECTURE,ACCEPTANCE,"
     "STATUS,RESOURCES,ASSET_PIPELINE}/ + docs/refs/；首页新增「关于 VIEW」（技术栈 + 5 个开源参考项目）；"
     "工程包按「只保留 React 一条构建路径」重新打包（112 文件 / 305 KB）。"),
    ("报告与答辩材料",
     "按课程模板重写实验报告（封面保留原件，40 页 / 21 表），关键技术按「现实依据 → 一般近似 → 本项目实现」"
     "三段式展开；生成 25 页答辩 PPT（16 张参考素材 + 授权清单），完成答辩。"),
]

LEFT = [
    ("A · 视觉一致性", [
        "城市偏写实霓虹、自然偏高饱和插画，两种风格并列时仍有割裂感；需要统一的调色/材质规范。",
        "水面（海洋与自然）只做了单平面反射与菲涅尔，缺折射与水下散射；岸线与水陆交界仍有接缝。",
        "自然远景只有地形 + 林带，缺云影、地面阴影遮蔽等大尺度间接光。",
    ]),
    ("B · 资产与管线", [
        "所有模型与贴图仍为程序化占位；docs/ASSET_PIPELINE.md 的 6 步接入流程已写好但未试点。",
        "城市建筑是少量参数化体块，尚无模块化 building kit；室内深度是着色器近似。",
    ]),
    ("C · 渲染技术", [
        "后处理只剩不发光层：全屏 Bloom 因过曝风险被移除，目前用局部外发光 Sprite 代替。",
        "缺屏幕空间反射（SSR）与体积雾；黑洞未解 Kerr 完整方程、非辐射转移，吸积盘为解析近似。",
        "GLSL 校验目前是语法 + 维度启发式，尚未接入 glslang 做真正的语义编译。",
    ]),
    ("D · 工程与测试", [
        "缺固定环境下的帧时间数据（当前 draw call 是单机单次采样），无低端设备降级验证。",
        "无跨浏览器回归与自动化视觉测试；CityGreybox 仍有 400+ 行，可再拆分。",
        "报告与 PPT 中的 6 处实机截图位仍是占位框，需答辩后补入最终截图归档。",
    ]),
]

NEXT = [
    "补实机截图与最终归档，把报告/PPT 的占位框替换为真实画面。",
    "统一四场景调色与材质规范（先定 2 个主色 + 1 个强调色的规则）。",
    "试点资产管线：至少把一个场景的占位几何替换为 glTF 资产，走完 6 步流程。",
    "补屏幕空间反射与体积雾，作为「真实感提升」的下一批效果。",
    "建立固定性能基准（分辨率 / DPR / 画质 / 机位固定），记录 P50 帧时间。",
]


def md() -> str:
    out = [f"# 周报 · {WEEK}", ""]
    out.append("## 一、本周完成")
    for i, (title, body) in enumerate(DONE, 1):
        out.append(f"{i}. **{title}**")
        out.append(f"   {body}")
    out.append("")
    out.append("## 二、交付物")
    for item in [
        "工程包 `VIEW-三维场景实时渲染-工程包.zip`（112 文件 / 305 KB，含运行说明与目录结构）",
        "实验报告 `计算机图形综合实验报告（题目自选）.docx`（40 页 / 21 表，封面保留课程模板）",
        "答辩 PPT `ThreeJS_Immersive_Scene_PPT.pptx`（25 页，含 16 张参考素材与授权清单）",
        "文档：`docs/ARCHITECTURE.md`、`docs/ACCEPTANCE.md`、`docs/STATUS.md`、`docs/refs/`（三份参考项目拆解）",
    ]:
        out.append(f"- {item}")
    out.append("")
    out.append("## 三、遗留内容")
    for group, items in LEFT:
        out.append(f"### {group}")
        for it in items:
            out.append(f"- {it}")
    out.append("")
    out.append("## 四、下周计划")
    for it in NEXT:
        out.append(f"- {it}")
    out.append("")
    return "\n".join(out)


def set_font(run, size, bold=False, cn=CN):
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.name = "Times New Roman"
    run._element.rPr.rFonts.set(qn("w:eastAsia"), cn)


def docx_build(path: Path) -> None:
    d = Document()
    sec = d.sections[0]
    sec.page_width, sec.page_height = Cm(21.0), Cm(29.7)
    sec.top_margin = sec.bottom_margin = Cm(2.54)
    sec.left_margin = sec.right_margin = Cm(3.17)

    p = d.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_font(p.add_run("计算机与大数据学院  综合实验周报"), 16, True, CN_HEAD)

    p = d.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_font(p.add_run("姓名：叶凯乐    学号：102401309    周次：第 3 周（%s）" % WEEK), 12)

    p = d.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_font(p.add_run("项目：VIEW · 三维场景实时渲染"), 12, True, CN_HEAD)

    def head(text):
        p = d.add_paragraph()
        p.paragraph_format.space_before = Pt(10)
        set_font(p.add_run(text), 14, True, CN_HEAD)

    def body(text, indent=0.0):
        p = d.add_paragraph()
        p.paragraph_format.space_after = Pt(2)
        p.paragraph_format.line_spacing = 1.15
        if indent:
            p.paragraph_format.left_indent = Cm(indent)
        set_font(p.add_run(text), 12)

    head("一、本周完成")
    for i, (title, text) in enumerate(DONE, 1):
        body(f"{i}. {title}", 0)
        body(text, 0.6)

    head("二、交付物")
    for item in [
        "工程包：VIEW-三维场景实时渲染-工程包.zip（112 文件 / 305 KB）",
        "实验报告：计算机图形综合实验报告（题目自选）.docx（40 页 / 21 表）",
        "答辩 PPT：ThreeJS_Immersive_Scene_PPT.pptx（25 页，附图片素材授权清单）",
        "文档：ARCHITECTURE / ACCEPTANCE / STATUS / refs 拆解",
    ]:
        body("· " + item, 0.3)

    head("三、遗留内容")
    for group, items in LEFT:
        body(group, 0)
        for it in items:
            body("· " + it, 0.6)

    head("四、下周计划")
    for it in NEXT:
        body("· " + it, 0.3)

    d.save(str(path))


if __name__ == "__main__":
    md_path = ROOT / "docs" / "WEEKLY_2026-12-05.md"
    io.open(md_path, "w", encoding="utf-8", newline="\n").write(md())
    print("md:", md_path, len(md_path.read_text(encoding="utf-8")), "chars")

    DESK.mkdir(parents=True, exist_ok=True)
    out = DESK / "102401309叶凯乐-图形学综合作业周报-第3周.docx"
    docx_build(out)
    print("docx:", out, out.stat().st_size, "bytes")
