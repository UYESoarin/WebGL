# MOTHLIGHT // Vesper-9 —— 逐项拆解（算法 / 辅助纹理 / 模型构成 / 配色 / 比例）

> 参照仓库：`https://github.com/hahaliu1029/fable5.2demo`（子目录 `mothlight/`，three r170，WebGL2）
> 目标图：`docs/refs/r3/city-goal-lanternrow.jpg`
> 本文只记录**能落到代码里的东西**：公式、常量、量级、构造方式。末尾给出与我们的差异和移植顺序。

---

## 0. 总体架构：为什么它能又便宜又好看

| 决策 | 具体做法 | 代价 / 收益 |
| --- | --- | --- |
| **全场景无灯光、无阴影** | `renderer` 一次灯光都不加；每个材质自己写光照（环境 + 街光高度衰减 + 解析路灯池 + 头灯锥） | 整个"光照"就是几次乘加；镜像 pass 与 cube map 重渲都极便宜。代价：没有真实遮蔽，靠 AO/描边/暗部压深伪造层次 |
| **所有大表面都是手写 `ShaderMaterial`** | 立面、地面、天空、雨、道具、行人、光锥、蒸汽、全息蛾、车辆 | 可以精确控制每个像素的"假光照"，可单元测试地调参 |
| **一切几何是 instanced box** | 694 栋楼 = 1 draw call；13,695 个道具箱 + 路灯 = 1 draw call；光锥 = 1；蒸汽 = 2；行人 = 1；雨 = 1 | 全城 ~10 个 draw call，几何预算全给像素 |
| **后处理链固定 5 段** | Render → Sanitize(NaN) → Bloom → Grade → Output(ACES) | Sanitize 放在 Bloom **之前**：一个 NaN 会被 Bloom 糊成大片黑块（他们的两个"黑矩形"bug 就是它） |
| **无外部贴图** | 招牌用 canvas 2D 画成纹理；噪声全在 GLSL 里；车辆/行人模型由 Blender 脚本生成顶点色 | 自包含、无加载 |

---

## 1. 城市生成（`src/city.js`）：比例关系全在这里

```
N = 9 个街区/边，BLOCK = 60 m，ROAD = 16 m，PITCH = 76 m
HALF = (9*76 + 16)/2 = 350 m（岛半径），BOUND = 348（可走范围）
RAIL = 1.5*PITCH = 114 m，RAIL_Y = 14 m（单轨环）
街区内部可用 51×51（中心 ±25.5），楼与楼之间留 3 m 巷道
```

**五个分区**（3×3 核心 + 四个风车臂，GLSL 里用同一个 `districtAt()` 复刻）：

| 分区 | 色（线性 RGB） | 楼高 | 高度幂 | 最大地块 | 亮灯比例 |
| --- | --- | --- | --- | --- | --- |
| core 企业尖塔 | `0.25, 0.80, 1.00` | 70–190 | 1.3 | 40 m | 0.50 |
| market 夜市 | `1.00, 0.45, 0.12` | 12–38 | 1.0 | 20 m | 0.62 |
| lantern 出租楼 | `1.00, 0.14, 0.50` | 22–70 | 1.2 | 24 m | 0.55 |
| glass 玻璃塔 | `0.55, 0.35, 1.00` | 40–120 | 1.4 | 30 m | 0.42 |
| sump 泵站 | `0.30, 1.00, 0.42` | 10–40 | 1.0 | 30 m | 0.30 |

派生规则：
- 地块用**递归 guillotine 切分**，切到 ≤ `maxLot` 或深度 3 为止，切缝即巷道；
- 楼体 = 地块内缩 3 m，小于 7 m 跳过；
- 高度 `h = hMin + (hMax-hMin) * rand^pow`（pow>1 → 矮楼多、少数超高）；
- **退台**：`h>35 && w>12 && d>12` 且 45% 概率，在上方加一个 **0.64 倍占地、1.2–1.5 倍原高** 的盒体（这就是"至少一级 setback"的来源，报告里说轮廓仍偏方，问题在于只有一级）；
- 中央尖塔：`30×30×12` 台基 → `16×16 → 170` → `9×9 → 245` → `2.4×2.4 → 310`；
- 远景：150 个盒子，半径 `HALF+70 … HALF+330`，宽 26–80 m，高 70–360 m，亮灯 0.25–0.6 —— **只做剪影，不可达**；
- 道具 13,695 个：屋顶空调/楼梯间/水箱/天线（每楼 1–6 个、按面积 `/55` 决定数量、中心 3.4 m 内留空以便落脚）、摊位、自动售货机、花箱、木箱、管道、阳台、灯笼串、雨棚；
- 路灯：**解析格点**——每个街区四角各两组，位置固定为 `(cx ± 15, cz ± 28.6)` 与 `(cx ± 28.6, cz ± 15)`，杆高 5.7 m，灯头在 5.5 m、外挑 0.85 m。

---

## 2. 立面着色器（`shaders.js: buildingMaterial`）：整个城市 90% 的观感

### 2.1 顶点：把每个盒面变成"按米计的局部坐标"

```glsl
vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
bool xf = abs(normal.x) > 0.5;
float fw = xf ? aSize.z : aSize.x;
vFace = vec3((xf ? position.z : position.x) * fw + fw * 0.5, position.y * aSize.y, fw); // x 沿墙米数, y 高度米数, z 墙宽
```

> 关键点：**窗格、窗台、楼层线全部用"米"算**，所以同一套 shader 在 8 m 小楼和 190 m 塔上物理尺度一致。实例属性只有三个：`aSize(w,h,d)`、`aTint(district 色 × (0.75+0.4seed))`、`aParams(seed, style, litFrac, y0)`。

### 2.2 窗格网格

```glsl
vec2 cs = style < 0.5 ? vec2(2.4, 3.2) : style < 1.5 ? vec2(1.5, 3.6) : vec2(4.2, 2.9); // 窗宽、层高（米）
float cols = max(1.0, floor((W - 1.0) / cs.x));
float mu = (W - cols * cs.x) * 0.5;          // 两侧留边，避免半扇窗
vec2 g = vec2((u - mu) / cs.x, v / cs.y);
vec2 id = floor(g), f = fract(g);
float inb = step(mu, u) * step(u, W - mu) * step(y0 < 0.5 ? 4.2 : 0.4, v) * step(v, H - 1.2);
```

- 层高 3.2 / 3.6 / 2.9 m 三档，窗宽 2.4 / 1.5 / 4.2 m 三档 —— 对应"出租楼窄窗、办公楼中窗、市场宽窗"；
- 底部 4.2 m 以上才开窗（底层留给店面），顶部留 1.2 m 女儿墙。

### 2.3 亮灯：**逐窗 + 整层成组**，而不是纯随机

```glsl
vec2 key = id + seed * 71.3 + fid * 13.7;
float floorR = hash11(id.y * 1.7 + seed * 91.0);
float lit = max(step(1.0 - litFrac, hash21(key)), step(0.94, floorR)) * step(0.1, floorR);
```

`step(0.94, floorR)` = 6% 的楼层**整层同亮**（办公室/整层公寓），`step(0.1, floorR)` 让少数楼层彻底暗着。这比"每窗独立 50%"要真实得多，也是"一片片亮"而不是"雪花"的原因。

窗色：55% 暖 `(1.0,0.70,0.40)`、30% 冷 `(0.55,0.80,1.0)`、15% 分区色；亮度 `0.3+0.85*hash`；**1.5% 的窗会闪**（`fl>0.985` 时按 `3–43 Hz` 的阶梯门控乘 0.35–1.0，模拟电视/坏灯管）。

### 2.4 室内映射（interior mapping）：窗后有真房间

```glsl
vec3 Vd = normalize(vWorld - cameraPosition);
vec3 ray = vec3(abs(vN.x) > 0.5 ? Vd.z : Vd.x, Vd.y, max(-dot(Vd, vN), 0.03)); // 立面局部视线
vec3 rm = room(wf, ray, cs * (1 - 2*pad), 3.4, key, 0.0);
```

`room()` 的核心是**把视线和"玻璃后 3.4 m 的一个盒子"求交**：

```glsl
vec3 o = vec3(wf * rs, 0.0);
vec3 t3 = (vec3(dir.x > 0.0 ? rs.x : 0.0, dir.y > 0.0 ? rs.y : 0.0, depth) - o) / dir;
float t = min(t3.x, min(t3.y, t3.z));
vec3 h = o + dir * t;                 // 命中点
float fade = 1.0 - 0.5 * h.z / depth; // 房间内部自带"进深变暗"
```

命中面决定内容：
- **后墙**（`t3.z` 最小）→ 室内：
  - 家具：`furn = smoothstep(0.38, 0.34, q.y) * step(0.3, hash(key+5))`（贴地一条深色带 = 床/柜/桌）;
  - 挂画/屏幕：`|q.x-0.3-0.4hash| < 0.13 && |q.y-0.62| < 0.14` 且 55% 概率 → 叠 `(0.25,0.55,0.9)*0.5` 冷光；
  - 明暗：`vec3(0.62 - 0.42*furn) * fade`；
- **天花板** → `0.95` 亮（顶灯）；**地板** → `0.36` 暗；
- **侧墙** → `0.72`。

店面（`shop=1`）走后墙的另一支：格点 `h.xy * (2.2, 2.7)`，每格随机 RGB 作为"货品"，`item` 掩码挖出商品之间的缝隙，底部 12% 是货架挡板 —— 这就是远景里那一片片彩色小方块。

### 2.5 玻璃与窗框

```glsl
vec3 win = mix(vec3(0.010,0.014,0.024) * (0.5 + rm), wc * bright * rm * 0.82, lit);
win *= mix(1.0, 0.45 + 0.3*step(0.5, fract(wf.y*16.0)), step(0.6,hash(key+1.3)) * step(cut, wf.y)); // 半拉百叶
win *= 0.2 + 0.8*smoothstep(0.0, 0.05, edge);       // 窗框
win += vec3(0.02,0.03,0.055) * pow(1.0-ray.z, 3.0); // 掠射角玻璃反光
```

`ray.z` 是视线与法线夹角的余弦，掠射时 `1-ray.z→1`，正好给出菲涅尔式玻璃亮边。

### 2.6 远景去闪烁（比我们的 fwidth 方案更彻底）

```glsl
float aa = max(fwidth(g.x), fwidth(g.y));              // 一格窗在屏幕上占几像素的倒数
col = mix(col, wcol + vec3(0.8,0.72,0.62) * litFrac * 0.16 * inb, smoothstep(0.35, 0.9, aa));
```

格子在屏幕上小于 ~3 px 时，直接混到"这栋楼的平均亮度"（墙面 + 亮灯比例 × 暖白），不再逐窗采样。我们现在的做法是**整体淡出窗光**，会在远处留下"没亮的黑楼"；他们的做法保留平均亮度，所以远景仍是一片灯火。

### 2.7 墙面、楼层线、水平向漫射

```glsl
vec3 wall = mix(vec3(0.050,0.052,0.062), vec3(0.078,0.062,0.052), hash11(seed*57.0)) * (0.7 + 0.6*hash11(seed*23.0));
wall *= 0.5 + 1.1 * vnoise(vec2(u*1.3 + seed*40.0, v*0.07)) * (0.5 + vnoise(vec2(u*0.21, v*0.5 + seed*9.0))); // 竖向雨痕 × 横向脏污
vec3 amb = vec3(0.07,0.08,0.16) + (soft*0.32 + vec3(1.0,0.72,0.45)*0.3) * exp(-vWorld.y*0.1);  // 街光每 10 m 衰到 1/e
```

- `vnoise(u*1.3, v*0.07)`：横向高频、纵向极低频 = **竖向雨痕**；再乘 `vnoise(u*0.21, v*0.5)` 得到大块脏污；
- **街光高度衰减 `exp(-y*0.1)`** 是全城"底部暖、顶部冷"的统一配方（道具、行人也都用同一个指数）；
- 楼层线：`wcol *= 1 + 0.9*smoothstep(0.08,0.05,f.y)*inb`（每窗底部一窄条更亮 = 窗台/楼板挑出）。

### 2.8 底层店面：三种"档口"，各 ~1/3

```glsl
float bw = W / max(1.0, floor(W / 5.0));   // 每档 5 m 宽
float kind = hash11(bay*7.0 + seed*53.0 + fid);
kind > 0.42 → 开店：room(..., depth 4.5, shop=1) * 0.45 + 三根竖向玻璃框 + 掠射反光
kind > 0.15 → 卷帘门：sin(sf.y*70)*0.6+0.4 的波纹 + 涂鸦噪声 + 分区色 *0.05
否则        → 后勤门：深色门板 + 一条 3.5 cm 宽的红色门灯 *(1.6)
```

再加一条 `vTint * smoothstep(0.07, 0.02, |v-3.85|)` 的**店招灯带**（0.1 m 高、整面墙贯穿）。

### 2.9 霓虹镶边与屋顶

- 竖向转角条：60% 的楼在两侧 `smoothstep(0.16,0.05,min(u, W-u))` 上 `vTint*1.0`；
- 冠部条：45% 的楼在顶下 0.1–0.3 m 处；
- 屋顶：`fbm` 水渍 + `fract(3 m)` 分缝 + **女儿墙发光** `vTint*smoothstep(0.45,0.2,edge)*0.9` + `vTint*0.03*exp(-edge*0.25)`（从上看屋顶也有轮廓）。

---

## 3. 湿地地面 + 平面镜（`groundShader`）

地面本身是 `Reflector` 的**自定义 shader**（`PlaneGeometry(3200,3200)`，RT 1024²，`clipBias 0.003`），一份代码同时负责：铺装、车道线、斑马线、LED 路缘、路灯池、积水、反射。

```glsl
float land = step(max(|p.x|,|p.y|), 350.0);              // 岛内/海上
float puddle = smoothstep(0.46, 0.60, fbm(p*0.075 + 3.0)); // 一层超低频噪声，整条街 2–4 摊
if (m < 30.0) {  // 人行道：1.5 m 石板
  alb = mix(vec3(0.05,0.05,0.058), vec3(0.014), smoothstep(0.45,0.5, max(t))); // 缝
  alb *= (0.6+0.5*hash(floor(p/1.5))) * (0.6+0.8*fbm(p*1.7));                  // 磨损/污渍
  puddle *= 0.45;
} else {         // 车行道：车道线 + 斑马线 + LED 路缘
  paint = smoothstep(0.2,0.1,|r.x-38.0|) * step(0.5, fract(r.y/6.0)) * step(|r.y|,22.0);
  emis += tint * smoothstep(0.11,0.03,|r.x-30.2|) * 0.9;   // 路缘灯带
}
// 路灯池：解析，不需要灯
float d1 = length(a - vec2(15.0,29.4)), d2 = length(a - vec2(29.4,15.0));
float pool = (exp(-d1*d1/34.0) + exp(-d2*d2/34.0)) * land * step(max(bc), 305.0);
col = alb * (vec3(1.0,0.72,0.45)*pool*2.2 + tint*0.3 + vec3(0.08,0.1,0.2)) + emis;
```

反射（真正的"湿"）：

```glsl
float fres = 0.03 + 0.97 * pow(1.0 - clamp(V.y,0.0,1.0), 4.0);
vec2 rip = vec2(vnoise(p*2.1 + uTime*vec2(0.7,0.4)), vnoise(p*2.1 - uTime*vec2(0.5,0.8)+9.0)) - 0.5;
float ring = sin(length(fract(p*0.35 + rip*0.2) - 0.5) * 50.0 - uTime*9.0) * hash21(floor(p*0.35 + rip*0.2)); // 雨点涟漪
float blur = mix(0.032, 0.006, puddle);           // 湿沥青糊、积水清
vec2 off = rip*mix(0.012,0.03,puddle) + vec2(0.0, ring*0.004*puddle);
for (int i = 0; i < 4; i++) {                     // 4 次沿"颗粒"方向的抖动采样 = 粗糙反射
  vec2 j = (grain + vec2(0.0, float(i)-1.5)*0.7) * blur;
  refl += texture2DProj(tDiffuse, vec4(vUv.xy + (off+j)*vUv.w, vUv.zw)).rgb;
}
col += refl * 0.25 * fres * mix(0.5, 1.0, puddle);
```

> 与我们现在的差别：①他们**只有一层地面**（岛 + 海），所有贴图细节是算出来的；②`ring` 是**雨点涟漪**且只在积水里；③`blur` 随积水程度变，干路糊、水洼清；④反射权重额外乘 `fres`，所以抬头看是漆黑、低角度看才是镜子。

---

## 4. 天空 / 雨 / 光锥 / 蒸汽 / 行人 / 拖尾

| 效果 | 关键做法 |
| --- | --- |
| 天空 | `col = mix(fogColor, fogHigh, smoothstep(0,0.5,h))`；云用 `cp = d.xz/(|h|+0.2)` 的 `fbm(cp*1.4 + t*0.012)`（把方向投影到水平面再采样，避免极点压缩）；云光用 `vnoise(cp*0.5)` 在品红/青之间混；闪电 `uFlash`；极光只在大结局后出现：`sin(ang*3 + fbm*5 + t*0.12)` 切出带 + `vnoise(ang*46, t*0.4)` 做竖向射线 |
| 雨 | 顶点里 `p = aSeed*uBox`，`p.y -= t*(24+seed*14)`，`p.x += t*2.5`，`p = mod(p - cameraPosition, uBox) - uBox*0.5 + cameraPosition`（**跟随相机回卷**，9000 条）；第二顶点 `aEnd` 加上 `(0.09,0.9,0)` 形成雨丝；alpha 随水平距离淡出 |
| 路灯体积光锥 | `ConeGeometry(2.7, 5.5, 20, 1, true)`，每灯一个实例、`renderOrder 2`；片元 `body = |dot(normalize(vN), V)|^1.6`（**按视线削薄轮廓**）、`a = body * vH^1.7 * 0.16 * (0.85+0.15noise)`；输出用 `applyFog(col) - applyFog(0)` 让加法混合也受雾影响 |
| 蒸汽 | 两片交叉 quad，片元用 fbm 扭曲 + 上宽下窄的 `spread`，加法混合，`renderOrder 3` |
| 行人 | 420 个 instanced；`aPart` 区分身体/左右腿/伞盖/伞杆；腿绕 `y=0.82` 旋转 `sin(t*stride + phase)*0.6`，左右相反；无伞时伞盖顶点塌到 0；菲涅尔 `^2.5` 描边光 |
| 飞车拖尾 | `PlaneGeometry(1.7,16)` 沿 -z 拉伸，`a = vUv.y^2.2 * smoothstep(0.5,0.15,|x-0.5|)`，颜色 `(1.6,0.16,0.1)` |
| 招牌 | canvas 画纹理（`NEON = #ff2d95 #00e5ff #ffb300 #7dff5a #b56bff #ff5a36 #f4f7ff`）；横向 4.5–9 m 宽挂在 y 4.9–9；竖向 5–8 m 挂在 y 6–22；巨幅广告 12–22 m 挂在 >44 m 高楼的临街面 y 20–60；亮度 1.4–1.9 倍，按分区"繁华度"调概率 |

---

## 5. 后处理与画质

```
renderer: ACESFilmicToneMapping, exposure 1.1, antialias: false
target: WebGLRenderTarget({ type: HalfFloatType, samples: 4 })   // MSAA 在 EFF 的 target 上
pass: Render → Sanitize(NaN→0, clamp 0..40) → UnrealBloom(strength .55, radius .65, threshold .9)
      → Grade(chromatic offset = c*r²*0.008, vignette 1-r²*0.85, grain 0.012) → OutputPass
pixelRatio = min(dpr, 1.5)
```

> 注意：**他们的 MSAA 是开着的（samples:4）**，与我们踩过的 "MSAA+Bloom 白屏" 不冲突——区别在 three 版本（r170 vs 我们的 r187）与 RT 配置。我们恢复 MSAA 时要在自己版本上做 A/B 验证。

---

## 6. 与我们的项目（VIEW）的差异对照

| 维度 | MOTHLIGHT | 我们 | 结论 |
| --- | --- | --- | --- |
| 光照 | 全假（无灯无阴影） | 真方向光 + PCF 阴影 + 半球光 + IBL | **保留真光**（我们的 diorama 需要柔和落影），但把"街光高度衰减 / 解析灯池 / 头灯锥"这些解析项加进来 |
| 材质 | 全手写 unlit `ShaderMaterial` | 标准材质 + `onBeforeCompile` 打补丁 | 继续用补丁（保留 PBR 与阴影），**把 interior mapping / 远景平均 / 店面三态搬进补丁** |
| 立面 | 694 栋 instanced，属性显式给出 | 3 栋，尺寸写死 | 我们不需要 instancing，但**窗格常量要换成"米"**（3.2/3.6 m 层高、1.5–4.2 m 窗宽），并对三栋各给一套 style |
| 地面 | 一层 3200² 岛 + Reflector 1024² | 展台 40×40 + 自管 ShaderMaterial + Reflector | 我们的地面更小，**解析灯池 / 车道线 / 路缘灯带 / 雨点涟漪可以直接搬**（坐标改成我们的） |
| 天空 | 方向投影 + fbm | Backdrop 三段色 + 云卷 | 搬"方向投影采云"和闪电；极光可选 |
| 雨 | 9000 条相机跟随盒 | 1400 条世界坐标 | 搬回卷盒（数量按我们性能预算调） |
| 后处理 | Sanitize + Bloom + Grade + ACES | Bloom + SMAA + Grade + DOF | **加 Sanitize（防黑块）**、把 grade 的色散/颗粒参数抄过来 |
| 资产 | 无（Blender 脚本生成） | 用户后续导入模型 | 现阶段全部程序化，导入后替换 |

---

## 7. 移植顺序（每步都可独立验收）

**C-A 立面（最高收益）**
1. 窗格常量换成米制：层高 3.2/3.6、窗宽 2.4/1.5/4.2，底部 4.2 m 以下留给店面、顶部 1.2 m 女儿墙；
2. 亮灯改「逐窗 + 6% 整层成组 + 1.5% 闪烁」；
3. interior mapping（`room()`，深度 3.4 m，后墙/天花板/地板三面 + 家具/挂画）；
4. 远景平均替换现在的整体淡出（`aa` 门控，保留 `litFrac` 平均亮度）；
5. 楼层线 + 竖向雨痕 + 街光 `exp(-y*0.1)`；
6. 底层三态档口（开店/卷帘/后勤门）+ 店招灯带。

**C-B 地面**
7. 解析路灯池（`exp(-d²/34)`）+ LED 路缘 + 车道线/斑马线；
8. 反射加 `fres` 权重、`blur` 随积水、4-tap 颗粒抖动、**雨点涟漪 ring**。

**C-C 氛围**
9. 灯锥改「轮廓削薄 + `vH^1.7` + 雾差输出」；
10. 雨改相机跟随回卷盒 + 雨丝（第二顶点偏移）；
11. 天空改方向投影云 + 闪电。

**C-D 后处理**
12. 加 `Sanitize`（NaN/inf → 0，clamp 0..40，放在 Bloom 前）；
13. grade 抄色散 `c*r²*0.008`、vignette `1-r²*0.85`、grain `0.012`。

---

## 8. 不该照抄的部分

- **无阴影**：我们的 diorama 需要落影才能"立起来"，保留 PCF。
- **694 栋/13,695 道具的规模**：我们是三栋楼的展台，堆量只会变慢。
- **全 unlit**：会丢掉我们已有的 IBL/SMAA/DOF 体系，收益不值。
- **`samples: 4`**：需在本机 three r187 上单独验证（我们曾在 r187 + Bloom 上炸过）。
