# VIEW 阶段重建计划（V2.2 艺术指导落地）

> 依据：`init/refactor/01_场景艺术指导与效果重组方案.md`（下称「方案」）。
> 目标：把四个场景从「效果齐全」收敛到「典型、协调、自然、精致、小巧、游戏级」的微缩展品。
> 约束：不改首页 / HUD / 路由 / 参数面板样式；不重写黑洞 raymarch、鱼群分桶、地形生成、平面反射、统一 Canvas；不靠加数量/加发光解决问题。

---

## 1. 统一美术目标（Stylized Physically Based Diorama）

| 维度 | 标准 |
|---|---|
| 构图 | 一件展品只有 1 个主焦点 + 最多 2 个次焦点；必须留一块视觉安静区；缩到 25% 仍能一眼看出主角 |
| 形 | 大轮廓简洁、略带手工雕塑感；主形（礁体/山体/主塔/吸积盘）成立后才允许次级形与微细节 |
| 材质 | 粗糙度分层清晰；发光面积受控；禁止大面积纯白 emissive；同一粗糙度跨场景观感一致 |
| 光 | 每个场景一个主光 + 弱环境补光 + 少量局部点光；Bloom 只服务明确高光主体；暗角弱 |
| 动 | 同时运动元素不超过 2 类；运动路径必须与空间逻辑一致（鱼沿礁区、车沿车道、雨落地面） |
| 性能 | medium ≥50 FPS / high ≥40 FPS（黑洞 high ≥30）；draw calls ≤70、tris ≤300k |

**验收口径（来自方案 §9 DoD）**：关掉特效后场景仍然成立；开启特效后主题更清楚而不是更混乱。

---

## 2. 阶段划分

### V0 · 对照基线（只读，0.5 天）

- `npm run check` + `npm run build` 记录基线；四场景统一机位截图（high / medium）。
- 记录每场景 draw calls / tris / FPS 与参数快照 → `docs/visual-review/BASELINE.md`。
- 核对数量口径（树/草/岩/珊瑚/建筑实例数），修掉文档与代码不一致项。
- 产出：基线表 + 后续每批改动的对照基准。

### V1 · 三项最高收益修正（水下优先，2 天）

| 工作项 | 内容 | 验收 |
|---|---|---|
| V1-U 水下 | ① 鱼体占位重做（可读剪影、3 变体、尾鳍/背鳍/胸鳍）② 焦散降调（强度/覆盖/距离衰减）③ 水面顶板硬边软化 ④ 光束 7→3 ⑤ 礁区主体化（珊瑚分「块状礁盘」与「枝状」两型，围绕礁石成丛） | 灰盒下能读出「礁坡 → 沙地」；鱼远看一眼是鱼；不自发光网格 |
| V1-N 自然 | ① 溪流横剖面（水面—浅滩—河岸）② 草丛替单株草 ③ 树群聚类 + 3 个树种占位 ④ 主峰降尖、加肩部 | 能读出山地溪谷；草不是针栅栏；树成群 |
| V1-C 城市 | ① 窗灯亮度分布（多数暗、少数亮）② 建筑层级（主塔/副楼/裙房）③ 雨/反射/霓虹减法 ④ 人行道/路缘占位 | 能读出「主塔 + 主干道 + 广场」；不靠 Bloom 撑画面 |

> 本轮（当前提交）先行 **V1-U 水下**，因为它是方案 §9 阶段 1 的第一项，且问题最集中（焦散过曝、鱼不可读、水面硬边）。

### V2 · 艺术预设（1 天）

- 每场景一个「主展示 preset」（克制版）＋一个「技术演示 preset」（如 God Rays / 高 lensing）。
- 主 preset 默认关闭所有「技术演示开关」（`?god`、高 lensing、强 Bloom）。
- 参数分层：主参数 4–6 项进面板首屏，其余进「高级」。

### V3 · 占位资产 → 正式资产（用户采购后）

- 先做 1 树 + 1 鱼的 GLB 试点，登记到 `docs/assets/ASSET_REGISTER.md`，量 draw call / 材质数 / 纹理占用。
- 试点通过后才扩展；每个正式资产必须在代码里留下 **唯一替换点**（见 §3）。

### V4 · 稳定性回归（0.5 天）

四场景来回切换 10 次、画质档轮换、参数改回默认、resize、卸载释放（反射 RT / 纹理 / GLB 缓存）、`npm run check` + `npm run build`。

---

## 3. 占位资产规范（模型资源到位前的临时件）

原则：**占位件 = 未来正式模型的「同轮廓、同尺寸、同挂点」替身**。正式资产替换时只改几何来源，不改装配代码。

| 资产 | 占位文件 | 规格 | 正式替换点 |
|---|---|---|---|
| 鱼（3 变体） | `src/scenes/underwater/assets/placeholderFish.ts` | 梭形身体 + 尾鳍/背鳍/臀鳍/胸鳍；头朝 +Z、尾在 −Z、长度≈1、侧扁 0.62；3 变体：细长/宽体/小型 | `FishSchool.tsx` 的 `FISH_VARIANTS` → `useGLTF` + `SkeletonUtils.clone` |
| 枝状珊瑚 | `src/scenes/underwater/assets/placeholderCoral.ts` `branch` | 4 级分叉、主干粗 0.18、张角 25–40°、带回弯 | `Coral.tsx` 的 branch InstancedMesh |
| 块状珊瑚/礁盘 | 同上 `massive` | 半球 + 放射状沟脊 + 噪声起伏，flat 底 | `Coral.tsx` 的 massive InstancedMesh |
| 树（3 种） | 待建 `src/scenes/nature/assets/placeholderTrees.ts` | 针叶分层 / 阔叶团簇 / 枯枝；统一 1 单位高、根部原点 | `Trees.tsx` 的 species 表 |
| 街边道具 | 待建 `src/scenes/city/assets/placeholderProps.ts` | 路灯（杆+臂+灯头）、信号灯、人行道块、入口雨棚、屋顶设备 | `StreetProps.tsx` 的 props 表 |

所有占位件要求：
1. 原点在**接地点**，+Y 向上，模型正面朝 +Z（与 OrbitControls 默认视角一致）。
2. 尺寸用「作者尺度」定义，装配层用 `k = stage.halfSize / AUTHORED_HALF` 统一缩放，不单独硬编码。
3. 不使用外部贴图；颜色走材质参数或实例色，便于替换时对齐风格。
4. 每个占位件文件顶部注释：用途、规格、替换点、正式资产要求（三角面数上限/是否带骨骼/是否透明）。

---

## 4. 本轮（V1-U）改动清单

- 新增 `src/scenes/underwater/assets/placeholderFish.ts`、`placeholderCoral.ts`。
- `FishSchool.tsx`：三变体 InstancedMesh（3 draw call），朝向平滑、转弯侧倾，焦点鱼 1.45×（原 2.3× 过大）。
- `Coral.tsx`：枝状珊瑚轮廓重做（更粗、回弯、少枯枝感）+ 新增块状礁盘；按坡度/高度分区放置。
- `WaterSurface.tsx`：径向软边（不再出现矩形硬边顶板）、俯视 alpha 上限下调。
- 焦散默认值下调：`causticsIntensity 0.8→0.5`、`causticsScale 0.32→0.2`；`Scene.tsx` 兜底同步。
- `LightShafts` 束数 7→3，强度微降。

---

## 5. 文档与登记

- 资产登记：`docs/assets/ASSET_REGISTER.md`（占位件按行登记，正式导入时补 License / 面数 / 纹理 / 动画 / 处理记录）。
- 状态：`docs/STATUS.md` 记录本轮里程碑与回退点。
- 视觉对照：`docs/visual-review/`（用户截图按场景归档，作为下一轮判断依据）。
