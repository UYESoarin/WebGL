"""生成 PPT 兼容版报告需要的两张新示意图（Pillow，无 matplotlib）。
图 A：CPU→GPU 数据流（参数 → uniform → three 内部 → WebGL 调用）
图 B：四场景「现实依据 → 一般近似 → 本项目实现」对照（三列）
"""
import os
from PIL import Image, ImageDraw, ImageFont

OUT = os.path.join(os.path.dirname(__file__), "assets")
os.makedirs(OUT, exist_ok=True)

FONT_B = "C:/Windows/Fonts/msyhbd.ttc"
FONT_R = "C:/Windows/Fonts/msyh.ttc"
INK = (32, 40, 52)
GREY = (108, 118, 132)
BLUE = (62, 110, 176)
BLUE_BG = (232, 240, 250)
GREEN = (58, 140, 112)
GREEN_BG = (232, 245, 240)
AMBER = (186, 120, 40)
AMBER_BG = (252, 243, 230)
LINE = (196, 204, 214)


def font(size, bold=False):
    return ImageFont.truetype(FONT_B if bold else FONT_R, size)


def text(d, xy, s, size=22, bold=False, fill=INK, anchor="la"):
    d.text(xy, s, font=font(size, bold), fill=fill, anchor=anchor)


def box(d, xy, title, lines, fill, stroke, tsize=22, lsize=19, wrap=30):
    x0, y0, x1, y1 = xy
    d.rounded_rectangle(xy, radius=10, fill=fill, outline=stroke, width=2)
    text(d, ((x0 + x1) / 2, y0 + 16), title, tsize, True, stroke, "ma")
    y = y0 + 16 + tsize + 12
    for line in lines:
        for i in range(0, len(line), wrap):
            text(d, ((x0 + x1) / 2, y), line[i:i + wrap], lsize, False, INK, "ma")
            y += lsize + 8


def arrow(d, p0, p1, color=GREY, w=3):
    d.line([p0, p1], fill=color, width=w)
    x0, y0 = p0
    x1, y1 = p1
    if abs(x1 - x0) > abs(y1 - y0):
        s = 1 if x1 > x0 else -1
        d.polygon([(x1, y1), (x1 - 12 * s, y1 - 7), (x1 - 12 * s, y1 + 7)], fill=color)
    else:
        s = 1 if y1 > y0 else -1
        d.polygon([(x1, y1), (x1 - 7, y1 - 12 * s), (x1 + 7, y1 - 12 * s)], fill=color)


def fig_pipeline():
    W, H = 1680, 1060
    img = Image.new("RGB", (W, H), "white")
    d = ImageDraw.Draw(img)
    text(d, (48, 32), "图 3-2  Shader 的 CPU→GPU 数据流（参数到绘制的四段）", 30, True)
    text(d, (48, 76), "同一条链在四个场景复用；每场景只替换「参数表」与「材质实现」，其余各段共享", 20, False, GREY)

    box(d, (48, 140, 430, 316), "① 参数契约与状态", ["config.ts 声明参数", "sceneController 存值", "面板写入单个参数"], BLUE_BG, BLUE, 21, 18)
    box(d, (470, 140, 852, 316), "② 场景装配", ["Scene.tsx 读 params", "换算为 uniform 目标值", "材质只建一次"], BLUE_BG, BLUE, 21, 18)
    box(d, (892, 140, 1274, 316), "③ three 准备与上传", ["setProgram 选/编译程序", "refreshMaterialUniforms", "WebGLUniforms.upload"], AMBER_BG, AMBER, 21, 18)
    box(d, (1314, 140, 1632, 316), "④ GPU 执行", ["顶点阶段一次", "像素阶段一次", "GLSL ES 3.0"], GREEN_BG, GREEN, 21, 18)
    arrow(d, (430, 228), (470, 228))
    arrow(d, (852, 228), (892, 228))
    arrow(d, (1274, 228), (1314, 228))

    # 左：WebGL 六步对照（列宽 60 / 250 / 320）
    text(d, (48, 372), "回扣 WebGL：本项目代码插在哪一步", 21, True, BLUE)
    cols = [48, 108, 358, 700]
    d.rectangle((48, 410, 986, 442), fill=(238, 243, 250))
    text(d, (60, 418), "WebGL 步骤", 17, True, BLUE)
    text(d, (210, 418), "three 内部实现", 17, True, BLUE)
    text(d, (560, 418), "本项目插入点", 17, True, BLUE)
    rows = [
        ("① 编译链接", "WebGLPrograms.getProgram", ["onBeforeCompile 改源码", "+ customProgramCacheKey"]),
        ("② 顶点缓冲", "WebGLAttributes.update", ["BufferAttribute", "/ instanceMatrix"]),
        ("③ 属性布局", "setupVertexAttributes", ["ShaderMaterial 的", "attribute 声明"]),
        ("④ uniform", "WebGLUniforms.upload", ["uniforms.uTime.value", "+= dt"]),
        ("⑤ 状态", "WebGLState.setMaterial", ["blending /", "depthWrite"]),
        ("⑥ 绘制", "renderBufferDirect", ["Mesh / InstancedMesh", "/ Points / Sprite"]),
    ]
    y = 442
    for i, (a, b, cs) in enumerate(rows):
        h = 62
        if i % 2 == 0:
            d.rectangle((48, y, 986, y + h), fill=(250, 251, 253))
        text(d, (60, y + 12), a, 16)
        text(d, (210, y + 12), b, 15, False, AMBER)
        for k, line in enumerate(cs):
            text(d, (560, y + 8 + k * 22), line, 15, False, GREEN)
        d.line([(48, y + h), (986, y + h)], fill=LINE, width=1)
        y += h

    # 右：three 内部展开
    text(d, (1030, 372), "③ 展开：一次 render() 内的真实调用顺序", 21, True, AMBER)
    steps = [
        ("render()", "遍历场景 → projectObject"),
        ("setProgram()", "program 缓存 + uniform 反射表"),
        ("WebGLUniforms.upload()", "gl.uniform1f / 3fv / m4fv"),
        ("bindingStates.setup()", "VAO 缓存 → vertexAttribPointer"),
        ("renderBufferDirect()", "gl.drawElements / ...Instanced"),
    ]
    y = 414
    for i, (name, desc) in enumerate(steps):
        d.rounded_rectangle((1030, y, 1632, y + 78), radius=8, fill=(252, 251, 246), outline=AMBER, width=2)
        text(d, (1048, y + 12), name, 19, True, AMBER)
        text(d, (1048, y + 44), desc, 16, False, GREY)
        if i < len(steps) - 1:
            arrow(d, (1331, y + 78), (1331, y + 92), AMBER, 2)
        y += 92

    box(d, (1030, 890, 1632, 1000), "GPU：着色器在像素/顶点上并行执行",
        ["uniform 已上传为常量，纹理已绑定", "每个片元独立求值 → 写帧缓冲"], GREEN_BG, GREEN, 20, 17)
    arrow(d, (1331, 878), (1331, 890), GREEN, 3)

    p = os.path.join(OUT, "fig_pipeline.png")
    img.save(p)
    print("saved", p)


def fig_reality():  # 保留：报告里已改为表 3-1，此图仅备查，不再默认生成
    W, H = 1680, 900
    img = Image.new("RGB", (W, H), "white")
    d = ImageDraw.Draw(img)
    text(d, (48, 34), "图 4-1  从现实依据到本项目实现的三级映射", 30, True)
    text(d, (48, 78), "所有效果都按同一范式推导：物理/数学依据 → 受算力限制的一般近似 → 本次项目的具体实现", 20, False, GREY)

    heads = [("现实依据（物理/数学）", BLUE, BLUE_BG), ("一般近似手法", AMBER, AMBER_BG), ("本项目实现（代码对象）", GREEN, GREEN_BG)]
    xs = [(48, 560), (600, 1112), (1152, 1632)]
    for (x0, x1), (title, color, bg) in zip(xs, heads):
        d.rounded_rectangle((x0, 130, x1, 178), radius=8, fill=bg, outline=color, width=2)
        text(d, ((x0 + x1) / 2, 144), title, 21, True, color, "ma")

    rows = [
        ("阳光穿过水面折射聚焦", "用噪声函数模拟汇聚光斑", "caustics.ts: 梯度噪声脊线 + 朝上遮罩"),
        ("水中悬浮微粒散射光线", "屏幕空间径向累积（半分辨率）", "GodRays.tsx: 深度重建 + 28 步累积"),
        ("水面波动改变反射方向", "多层正弦叠加 + 菲涅尔项", "WaterSurface: Gerstner 位移 + pow(1-N·V)"),
        ("鸟群保持间距又同向", "分离/对齐/聚合三力叠加", "fishSchooling.ts: Boids + 边界软推力"),
        ("草地是致密细长叶片", "只画看得见的、按格稀疏", "GrassField: 26000 实例一次 draw"),
        ("云是水滴团簇散射阳光", "球团簇 + 噪声侵蚀边缘", "CloudVolumes: 团簇 + baseCut 平底"),
        ("夜间湿地反射霓虹", "镜像相机再渲一遍场景", "WetReflection: Reflector + 湿干模糊分级"),
        ("雨后路面有积水与涟漪", "遮罩 + 法线扰动近似", "cityMaterials: 积水掩码 + ripple 法线"),
        ("黑洞弯曲周围光线", "逐像素积分光线轨迹", "blackHole.ts: 零测地线 Verlet 积分"),
    ]
    y = 196
    for i, (a, b, c) in enumerate(rows):
        bg = (252, 253, 255) if i % 2 == 0 else (247, 249, 252)
        d.rectangle((48, y, 1632, y + 70), fill=bg)
        text(d, (66, y + 12), a, 18)
        text(d, (618, y + 12), b, 18, False, AMBER)
        text(d, (1170, y + 12), c, 17, False, GREEN)
        d.line([(48, y + 70), (1632, y + 70)], fill=LINE, width=1)
        y += 72

    p = os.path.join(OUT, "fig_reality.png")
    img.save(p)
    print("saved", p)


if __name__ == "__main__":
    fig_pipeline()
