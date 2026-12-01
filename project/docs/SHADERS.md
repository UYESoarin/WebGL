# 效果实现手册（SHADERS）

> 只列**核心原理**：这个效果「靠什么成立」，以及代码在哪个文件。各效果的深化方向见 [`ROADMAP.md`](./ROADMAP.md) 的 R2，陷阱与事故见 [`ARCHITECTURE.md`](./ARCHITECTURE.md)。
> 约定：噪声统一用 `src/engine/shaders/noise.ts` 的值噪声 + fBm；着色器只输出线性值（不要自己 gamma）。

---

## 水下 Deep Sea（`src/scenes/underwater/`）

| 效果 | 核心原理 | 代码 |
| --- | --- | --- |
| 焦散 | 两层 ridged 噪声取 `1−|2n−1|` 再幂次提亮，只在**朝上的面**（世界法线 y）叠加；再按深度做指数吸收 | `shaders/caustics.ts` · `applyCaustics` |
| 光束 | 面向相机的软边平面：横向 `1−|uv.x−0.5|·2` 取幂、纵向渐隐、噪声抖动透明度，加色混合不写深度 | `components/LightShafts.tsx` |
| 鱼群 | Boids 三规则（分离/对齐/聚合）+ 归巢与避障，**均匀网格分桶**降低邻域查询，`InstancedMesh` 批量绘制 | `components/FishSchool.tsx` |
| 海雪 | `Points` + CPU 逐帧位移，越界回卷 | `components/MarineSnow.tsx` |

## 自然 Stylized Nature（`src/scenes/nature/`）

| 效果 | 核心原理 | 代码 |
| --- | --- | --- |
| 地形 | fBm 草甸 + ridged 山脊 + 高斯山体叠加，局部区域把高度「台阶化」得到崖壁，顶点色按高度/坡度分层 | `terrain.ts` · `height` |
| 天空 | 视线方向做天顶→地平线渐变 + 太阳盘，卷云把视线方向**投影到平面**后采样 fBm | `shaders/sky.ts` |
| 云海 | 多层半透明水平面，uv 域扭曲的 fBm 做云絮，越远越淡 | `components/CloudSea.tsx` |
| 峰间云团 | billboard 实例（顶点里用视图矩阵构造朝向），径向软边 | `components/CloudPuffs.tsx` |
| 水面 | Schlick 菲涅尔（指数 3、F0 0.10）+ 折射项（水深指数吸收）+ 平面反射 RT + Blinn 高光 + 噪声扰动法线 | `components/Water.tsx` |
| 风动植被 | 顶点正弦位移，相位取实例矩阵位置，树冠按高度加权 | `components/GrassField.tsx` · `Trees.tsx` |

## 城市 Neon City（`src/scenes/city/`）

| 效果 | 核心原理 | 代码 |
| --- | --- | --- |
| 布局 | 贴主干道 frontage 排布 + 四象限街区，所有建筑用双轴围栏函数保证落在展台内 | `layout.ts` · `fitsSlab` |
| 建筑形态 | 5 类形态（板楼/塔楼/退台/斜顶/圆柱）分别用实例化几何拼装 | `components/Buildings.tsx` |
| 窗户 | 标准材质片元补丁：按楼层数决定行数、双哈希决定亮灯，用对象空间法线屏蔽顶/底面 | `components/Buildings.tsx` · `facadePatch` |
| 地面/积水 | 自管 `ShaderMaterial`：噪声遮罩出积水、稀疏随机涟漪、车道线自发光（同一 include 只能改一次，所以不复用标准材质的三个补丁） | `shaders/groundMaterial.ts` |
| 招牌 / 反光 / 环线 / 车流 / 雨 | CanvasTexture 实例化招牌；楼面→路面渐变条合批；闭合 CatmullRom 带状环线；弧长参数化车流；Points 裁成竖线 | `components/{NeonSigns,WetReflections,Skyway,Traffic,Rain}.tsx` |

## 太空 Black Hole（`src/scenes/space/`）

| 效果 | 核心原理 | 代码 |
| --- | --- | --- |
| 引力透镜 | 全屏 raymarch 解光子轨道 `a = −1.5·rs·h²·p/|p|⁵`（`h = p×v` 守恒），速度 Verlet + 自适应步长 | `shaders/blackHole.ts` · `BLACK_HOLE_FRAGMENT` |
| 吸积盘 | 射线穿盘时线性插值交点并累加发光；多次穿盘自然形成**二次像**与光子环；开普勒差速 + 多普勒增亮 | 同上 · `sampleDisk` |
| 星空 | 格点哈希星点（密度/星等/色温/闪烁分层）+ 银河带 fBm | 同上 · `sampleSky` |

## 通用

| 组件 | 核心原理 | 代码 |
| --- | --- | --- |
| 展台 | 正方体底座 + 四条地基侧壁（上缘随地形轮廓起伏）+ 地表兜底 | `src/engine/diorama/DioramaBase.tsx` |
| 后处理 | `EffectComposer`：Bloom → 调色 → 暗角；**`multisampling` 必须 0** | `src/engine/fx/ScenePostFx.tsx` |
| 共享背景 | 渐变天空球（无 HDR 时的占位） | `src/engine/Backdrop.tsx` |
