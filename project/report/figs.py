"""生成报告用的示意图（纯 Pillow 绘制，避免引入额外依赖）。

用法：python report/figs.py
输出：report/assets/fig_architecture.png、fig_frame.png、fig_layers.png、fig_perf.png
"""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

BASE = Path(__file__).resolve().parent
OUT = BASE / "assets"
OUT.mkdir(parents=True, exist_ok=True)

FONT_CN = "C:/Windows/Fonts/msyh.ttc"
FONT_CN_BOLD = "C:/Windows/Fonts/msyhbd.ttc"

BG = (255, 255, 255)
INK = (32, 38, 46)
MUTED = (108, 122, 138)
LINE = (150, 163, 178)

PALETTE = {
    "app": (232, 240, 254),
    "engine": (226, 244, 240),
    "scenes": (245, 236, 252),
    "contract": (255, 244, 226),
    "perf": (236, 246, 232),
}


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(FONT_CN_BOLD if bold else FONT_CN, size)


def center_text(draw: ImageDraw.ImageDraw, box, text: str, size: int, bold=False, fill=INK):
    f = font(size, bold)
    x0, y0, x1, y1 = box
    bbox = draw.multiline_textbbox((0, 0), text, font=f, spacing=6, align="center")
    w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
    draw.multiline_text(
        ((x0 + x1 - w) / 2, (y0 + y1 - h) / 2), text, font=f, fill=fill, spacing=6, align="center"
    )


def box(draw, box_xy, fill, text, size=20, bold=False, radius=10, outline=LINE):
    draw.rounded_rectangle(box_xy, radius=radius, fill=fill, outline=outline, width=2)
    center_text(draw, box_xy, text, size, bold)


def arrow(draw, p0, p1, color=MUTED, width=3, head=9):
    draw.line([p0, p1], fill=color, width=width)
    x0, y0 = p0
    x1, y1 = p1
    dx, dy = x1 - x0, y1 - y0
    length = max((dx * dx + dy * dy) ** 0.5, 1e-6)
    ux, uy = dx / length, dy / length
    left = (x1 - ux * head - uy * head * 0.6, y1 - uy * head + ux * head * 0.6)
    right = (x1 - ux * head + uy * head * 0.6, y1 - uy * head - ux * head * 0.6)
    draw.polygon([(x1, y1), left, right], fill=color)


def fig_architecture() -> Path:
    W, H = 1600, 1000
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)

    d.text((60, 40), "图 3-1  分层架构与单向依赖", font=font(30, True), fill=INK)
    d.text((60, 88), "app → engine ← scenes；只允许上层依赖下层，scenes 之间互不引用", font=font(19), fill=MUTED)

    # app 层
    box(d, (60, 150, 1540, 260), PALETTE["app"], "", outline=LINE)
    d.text((84, 166), "app 层 · 入口与编排", font=font(21, True), fill=INK)
    for i, (label, w) in enumerate(
        [("App / 路由\nuseSceneRouter", 300), ("SceneView\n装配与状态机", 300), ("sceneRegistry\n懒加载 + 元数据", 320)]
    ):
        x = 96 + i * 480
        box(d, (x, 200, x + w, 250), (255, 255, 255), label, 17)
    # 依赖箭头 app -> engine
    arrow(d, (800, 262), (800, 330))

    # engine 层
    box(d, (60, 332, 1540, 560), PALETTE["engine"], "", outline=LINE)
    d.text((84, 348), "engine 层 · 共享渲染基础设施（唯一 <Canvas> 就在这里）", font=font(21, True), fill=INK)
    cells = [
        ("SceneViewport\nCanvas / dpr / 清屏色", 300),
        ("CameraController\n轨道相机 + 复位", 300),
        ("DioramaBase\n博物馆展台", 300),
        ("ScenePostFx\n后处理链", 300),
    ]
    for i, (label, w) in enumerate(cells):
        x = 96 + i * 360
        box(d, (x, 386, x + w, 452), (255, 255, 255), label, 17)
    cells2 = [
        ("ViewportEnvironment\n程序化 IBL", 300),
        ("StageLight / 阴影", 300),
        ("shaders/noise\n噪声 GLSL 库", 300),
        ("metrics\nFPS / DRAW / TRI", 300),
    ]
    for i, (label, w) in enumerate(cells2):
        x = 96 + i * 360
        box(d, (x, 470, x + w, 536), (255, 255, 255), label, 17)

    # 契约
    box(d, (60, 590, 740, 690), PALETTE["contract"], "", outline=LINE)
    d.text((84, 604), "契约层 · src/types/scene.ts", font=font(20, True), fill=INK)
    d.text((84, 640), "SceneMeta · SceneParamSchema · SceneStageConfig · SceneMetrics", font=font(16), fill=MUTED)
    arrow(d, (400, 692), (400, 736))

    # scenes 层
    box(d, (60, 738, 1540, 940), PALETTE["scenes"], "", outline=LINE)
    d.text((84, 754), "scenes 层 · 四个自包含场景（各自 config.ts + Scene.tsx + components/ + shaders/）", font=font(21, True), fill=INK)
    for i, label in enumerate(["海洋 Ocean", "自然 Nature", "城市 City", "黑洞 Black Hole"]):
        x = 96 + i * 360
        box(d, (x, 800, x + 320, 900), (255, 255, 255), label + "\nconfig → Scene → 组件", 18)

    # 右侧说明
    d.text((60, 956), "红线：任何场景都不得自行创建 Canvas；跨场景复用一律下沉到 engine；参数只能通过 config.ts 契约注入。", font=font(18), fill=MUTED)
    path = OUT / "fig_architecture.png"
    img.save(path)
    return path


def fig_frame() -> Path:
    W, H = 1600, 760
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.text((60, 34), "图 3-2  每帧渲染时序（Canvas 内部装配顺序）", font=font(30, True), fill=INK)
    d.text((60, 80), "顺序影响正确性：相机 → 探针 → 场景 → 后处理；后处理链内部顺序决定最终色彩", font=font(19), fill=MUTED)

    lanes = [
        ("相机", "CameraController：阻尼跟随 → 限制距离/俯仰 → 写 camera 位姿", PALETTE["engine"]),
        ("探针", "MetricsProbe：关闭 info.autoReset → 采样 FPS/DRAW/TRI → 整帧结束后 reset", PALETTE["perf"]),
        ("场景", "Scene：useFrame 内更新 uTime / 实例矩阵 / Boids / 车流（不 setState）", PALETTE["scenes"]),
        ("后处理", "RenderPass → Bloom(可选) → Grade/暗角/景深 → SMAA → 输出 sRGB", PALETTE["app"]),
    ]
    y = 150
    for i, (name, desc, color) in enumerate(lanes):
        box(d, (60, y, 300, y + 96), color, name, 22, bold=True)
        box(d, (320, y, 1540, y + 96), (255, 255, 255), desc, 19)
        if i < len(lanes) - 1:
            arrow(d, (180, y + 98), (180, y + 128), color=LINE, width=2, head=7)
        y += 130

    d.text((60, y + 10), "关键约束：useFrame 内禁止 setState（每帧 setState 会触发 React 重渲染 → 帧率塌陷，见第 7 章事故 1）。", font=font(18), fill=MUTED)
    path = OUT / "fig_frame.png"
    img.save(path)
    return path


def fig_layers() -> Path:
    """效果分层示意：每个场景画面上看到的内容由哪几层叠加而成。"""
    W, H = 1600, 900
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.text((60, 34), "图 5-1  四个场景的画面构成（由下到上）", font=font(30, True), fill=INK)
    d.text((60, 80), "同一套「展台 + 天空 + 体积雾 + 后处理」骨架，替换中间三层即可得到完全不同的场景", font=font(19), fill=MUTED)

    groups = [
        ("海洋 Ocean", ["焦散 + 体积吸收", "丁达尔体积光", "Boids 鱼群 / 珊瑚", "海雪 + 水面"]),
        ("自然 Nature", ["地形 + 笔触贴图", "树冠 / 草 / 石", "云体积 + 水面", "天空穹顶"]),
        ("城市 City", ["灰盒路网", "立面 interior mapping", "湿地平面反射", "雨 / 车流 / 假泛光"]),
        ("黑洞 Black Hole", ["零测地线 raymarch", "吸积盘 + 多普勒", "程序化星空", "光子环"]),
    ]
    col_w = 340
    for gi, (title, layers) in enumerate(groups):
        x0 = 70 + gi * 380
        d.text((x0, 140), title, font=font(22, True), fill=INK)
        for li, label in enumerate(layers):
            # 从下往上：越靠下越底层
            y = 620 - li * 105
            shade = 236 - li * 12
            box(d, (x0, y, x0 + col_w, y + 82), (shade, shade + 4, 250), label, 18)

    d.text((70, 700), "底层：统一的博物馆展台 + FogExp2 + 画质档", font=font(20), fill=INK)
    box(d, (70, 736, 1490, 816), PALETTE["engine"], "engine 层：DioramaBase / StageLight / ScenePostFx / CameraController", 19)
    path = OUT / "fig_layers.png"
    img.save(path)
    return path


def fig_perf() -> Path:
    W, H = 1500, 700
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.text((60, 30), "图 6-2  首屏体积与场景分包体积", font=font(30, True), fill=INK)
    d.text((60, 74), "左侧为首屏静态依赖闭包，右侧为四个场景的独立分包体积（懒加载）", font=font(19), fill=MUTED)

    # 柱状图 1：首屏体积
    bars = [("手写分包表", 1170, (231, 111, 81)), ("懒加载边界", 202, (42, 157, 143))]
    base_y = 560
    for i, (label, value, color) in enumerate(bars):
        x = 150 + i * 260
        h = value / 1200 * 380
        d.rectangle((x, base_y - h, x + 120, base_y), fill=color)
        d.text((x - 6, base_y - h - 34), f"{value} KB", font=font(20, True), fill=INK)
        center_text(d, (x - 40, base_y + 12, x + 160, base_y + 46), label, 18)
    d.line([(100, base_y), (640, base_y)], fill=LINE, width=2)
    d.text((150, 620), "首屏静态闭包（入口 + 静态 import 链）", font=font(17), fill=MUTED)

    # 柱状图 2：场景分包体积
    scenes = [("海洋", 100), ("自然", 54), ("城市", 58), ("黑洞", 15)]
    d.line([(760, base_y), (1450, base_y)], fill=LINE, width=2)
    for i, (label, kb) in enumerate(scenes):
        x = 800 + i * 160
        h = kb / 110 * 380
        d.rectangle((x, base_y - h, x + 90, base_y), fill=(93, 141, 199))
        d.text((x + 6, base_y - h - 32), f"{kb} KB", font=font(18, True), fill=INK)
        center_text(d, (x - 20, base_y + 12, x + 110, base_y + 46), label, 18)
    d.text((800, 620), "场景分包体积（进入场景才加载；three 共享包 921 KB 同属懒加载）", font=font(16), fill=MUTED)
    path = OUT / "fig_perf.png"
    img.save(path)
    return path


if __name__ == "__main__":
    for fn in (fig_architecture, fig_frame, fig_layers, fig_perf):
        print(fn())
