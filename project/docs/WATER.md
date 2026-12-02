# 水面算法（水下场景）

> 代码：`src/scenes/underwater/components/WaterSurface.tsx`
> 参数：`src/scenes/underwater/config.ts`（组「海面」）
> 参考实现：GPU Gems Ch.1 Gerstner、UE4/UE5 Water、Far Cry / AC 系海洋（heightfield + noise）、Tessendorf FFT ocean

本文件把当前海面拆成「顶点 → 法线 → 着色 → 参数」四段，说明每一段对应哪个游戏级做法、我们做到哪、还差什么。

---

## 1. 顶点：大涌 + 两层流动噪声

```
位移 = Σ Gerstner(6 组)  +  两层流动 fBm  +  细碎噪声
```

| 分量 | 参数 | 作用 |
| --- | --- | --- |
| Gerstner ×6 | 波长 17 / 12.5 / 9 / 6.4 / 4.6 / 3.3，陡度 0.20→0.05 | 大涌与中浪；Gerstner 的尖峰宽谷是「波涛」手感来源 |
| 噪声层 A | 方向 `(0.82,0.57)`，慢 `t*0.075`，频率 `p*0.18*density` | 打散 Gerstner 的周期波脊（大尺度） |
| 噪声层 B | 方向 `(-0.64,0.77)`，快 `t*0.130`，频率 `p*0.44*density` | 高频闪烁与细碎起伏 |
| 细节噪声 | `p*0.55` | 「起鸡皮」级细节，只影响法线 |

**Gerstner 公式**（`gerstner()`）：

```glsl
k = 2π/λ;  c = sqrt(9.81/k)·speed;  f = k·(dot(d,p) − c·t);  a = steep/k;
x += d.x·a·cos(f);  y += a·sin(f);  z += d.y·a·cos(f);
∂y/∂x += steep·cos(f)·d.x
```

- `steep ∈ [0,1]`，>1 会让波峰自交（游戏里一般 clamp 到 0.7 以下，我们最大 0.20）。
- `speed` 让不同波长以不同速度传播（深水色散），否则所有波同步 → 假。

**为什么不直接用 FFT（Tessendorf）**：FFT 海面需要 CPU/GPU 每帧生成频谱纹理 + 多级 LOD 拼片，代码量与调试成本远超一个 diorama 场景的收益；本项目目标「典型、精致、小巧」，Gerstner+噪声在 20 单位见方的水面上已经足够。

---

## 2. 法线：解析 + 差分

```
n = normalize(−slope.x, 1, −slope.y)
slope  = Gerstner 的解析偏导  + 噪声层的中心差分梯度
```

- Gerstner 的偏导是**解析**的（`steep·cos(f)·d`），零额外采样。
- 噪声层必须用**有限差分**求梯度：`(f(p+ε) − f(p))/ε`，`ε = 0.45/density`（频率越高步长越小，否则梯度不准）。
- **位移必须同时进法线**，否则波形在动、光照不变，看起来像贴图平移。

---

## 3. 着色：菲涅尔 + 程序化天空反射 + 双叶镜面 + 泡沫

### 3.1 菲涅尔（Schlick）

```glsl
F0 = 0.02                      // 水/空气界面
fresnel = F0 + (1−F0)·(1−n·v)^5
reflAmount = clamp(fresnel·1.45 + 0.06, 0, 0.94)
```

- 物理 F0 只有 2%，所以**俯视时水面主要显示水色**、只在掠射角才整片反天光——这是「像水」而不是「像玻璃」的关键。
- `1.45` 是艺术放大系数（游戏里常见 1.2–2.0），让掠射反光更明显。
- 旧版用 `pow(1−n·v, 3)` 且权重仅 0.90+0.04，掠射几乎不反光 → 被用户指出「有反光没颜色 / 反光不够」。

### 3.2 反射：程序化天空按反射方向取样

```glsl
R  = reflect(−v, n)
Rn = normalize(R + vec3((ripple2−0.5)·0.06, 0, (ripple2−0.5)·0.06))  // 反射模糊
skyRefl = mix(waterSkyColor(R), waterSkyColor(Rn), 0.5)
```

- `waterSkyColor(dir)`：天顶→地平线渐变 + 两级太阳晕，**不依赖 HDR 贴图**。
- 因为 `R` 随波面法线摆动，天空取样逐像素变化 → 水面才有明暗层次，而不是「一层均匀薄膜」。
- `Rn` 的半像素扰动是廉价的「粗糙反射」近似（游戏里用 mip 或 GGX 预滤波；我们水面粗糙度低，0.06 足够）。

### 3.3 太阳镜面：双叶高光

```glsl
sunDot = clamp(dot(R, sunDir), 0, 1)
spec = pow(sunDot, 900)·6.0 + pow(sunDot, 60)·0.5
col += skyRefl · spec · reflAmount
```

- 锐利核心（900 次幂）给「闪点」，宽晕（60 次幂）给「整片泛光」；单叶高光会像塑料。
- 乘 `reflAmount`：菲涅尔越强，镜面越亮，物理上自洽。

### 3.4 水色与透射

```glsl
deepTint    = uDeepColor·1.25                     // #05182f 深蓝
shallowTint = mix(uDeepColor, vec3(.07,.26,.55), .50)  // 波峰偏浅蓝
body = mix(deepTint, shallowTint, smoothstep(.15,.95,crest)·.55 + .10·ripple)
col  = mix(body, skyRefl, reflAmount)
alpha = 0.86 + 0.12·fresnel + 0.05·trough + foam·0.10   // 上限 0.99
```

- alpha 从 0.86 起：**水面基本不透明**（用户要求「减少透射」），代价是看不到海床；如需浅滩透视，可改成按水深插值。
- 泡沫只在 `crest > 0.86` 出现，且用噪声破碎，避免「整片白帽」。

### 3.5 水下仰视：斯涅尔窗

`eyeBelow = cameraPosition.y < uSurfaceY` 时切另一套着色：

- 窗内：天空色（近全反射区外的折射区），半径由波面法线水平分量 `wobble` 推动 → 窗口会「呼吸」。
- 窗外：全反射深色（TIR），边界有窄的临界角亮环 `crit = exp(-((r - 0.40)/0.045)²)`。
- 这些都是「从水下看水面」的物理现象，游戏里通常用反射探针 + 深度纹理实现；我们因为只有单个水面，用解析近似。

---

## 4. 参数（组「海面」）

| key | 默认 | 范围 | 说明 |
| --- | --- | --- | --- |
| `waveHeight` | 1.3 | 0–2.5 | 浪高倍率（乘到所有 Gerstner 陡度） |
| `waveSpeed` | 1 | 0.2–2.2 | 整体时间流速 |
| `rippleDensity` | 1 | 0.2–3 | 缩放**两层流动噪声**的频率（位移与法线同时生效），越大波纹越细密 |
| `waveDensity` | 1 | 0.5–2.5 | 缩放**六组涌浪**的波长（λ ÷ wd），越大波峰越密、深水色散下传播也更快 |

`rippleDensity` 同时缩放 `p*0.18 → p*0.18·density`、`p*0.44 → p*0.44·density`，并把差分步长改为 `0.45/density`，保证梯度准确。

---

## 5. 与游戏级实现的差距（明确「还差什么」）

| 能力 | 游戏常见做法 | 本项目 |
| --- | --- | --- |
| 大尺度波形 | FFT 频谱（Tessendorf） or Gerstner 拼片 | Gerstner ×6（够用，规模小） |
| 细节法线 | 法线贴图 flow map 双层滚动 | 程序化噪声双层滚动（等价思路，无贴图） |
| 反射 | 反射探针 / SSR / 平面反射 RT | 程序化天空按 R 取样（无场景物体反射） |
| 折射 | 场景颜色 RT + 深度差着色 | 无（水面不透明） |
| 泡沫 | 泡沫贴图 + 深度/坡度遮罩 | 程序化 crest 遮罩 |
| 浅水色 | 深度纹理驱动 absorption | 简化：深/浅双色 + crest |
| LOD | 视距分级网格 | 单一 128×128 |

结论：在「单场景、20 单位见方、风格化」的约束下，当前实现已达到「原理正确、观感成立」的程度；
若后续要冲「实景级水面」，优先级是 **深度纹理浅水色 → 平面反射 RT（可复用 city 的 `usePlanarReflection`）→ 泡沫贴图**。

---

## 6. 性能

- 顶点：128×128 = 16.4k 顶点；每顶点 6 组 Gerstner + 11 次 3 阶 fBm（≈33 次噪声采样）。移动端可降细分到 96² 或把 fBm 阶数降到 2。
- 片元：1 次 `waterSkyColor`×2 + 2 次噪声，成本很低。
- 水面单个 draw call（一个 PlaneGeometry + 一个 ShaderMaterial）。


---

## 7. 最近一轮：天空对齐、不透明度、反射/折射插值、水下仰视去灰白

1. **天空过渡面对齐水面**：`Backdrop` 新增 `horizonY`，片元把方向 `dir.y` 换成
   `(vWorldY - uHorizonY) / uRadius`，渐变过渡带正好落在水面高度（水下场景传 `SURFACE_Y * k`）。
   同时 `waterSkyColor()` 的 zenith/horizon 改成与 Backdrop 相同的色值（#7db4e6 / #d7e9f5），
   水面反射的天空与背景天空是同一片 → 地平线处不再有色带断层。
2. **减小透明混合**：水面 alpha 从 `0.86 + …` 提到 `0.94 + 0.05*fresnel - 0.02*trough`（上限 0.995），
   水色足以盖住海床，不再是一层薄膜。
3. **反射/折射显式插值**：`vec3 col = mix(refracted, reflected, reflAmount)`，
   其中 `refracted = body`（水色/透射）、`reflected = skyRefl`（天空反射）、
   权重 `reflAmount = fresnel*1.45 + 0.06`。连续、无跳变。
4. **水下仰视去灰白**：透光窗半径从 0.62→0.34 收紧、抖动 0.22→0.10；
   透光区颜色 `mix(uSkyColor*0.30, uDeepColor*1.6, 0.45)` 压暗去饱和；
   全反射区用 `uDeepColor*(0.85+0.45*ripple)` 的青黑而不是亮灰；alpha 0.90–0.97。
5. **新增 `waveDensity`**（见上表）：只缩放 Gerstner 波长，与 `rippleDensity`（噪声频率）正交，
   一个管「涌浪大小/疏密」，一个管「细纹密度」。
