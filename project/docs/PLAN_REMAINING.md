# 剩余工作清单（2026-12-03 整理）

> 口径：以 `docs/REFS_MOTHLIGHT.md`（城市）、`docs/PLAN_R3_REFERENCE.md`（三场景 R3 排期）、
> `docs/REFS_*` 里的参考实现为准；每完成一批就跑 `npm run check` + `npx vite build`，
> 写一行 `docs/STATUS.md`，并提交一次 git（提交信息里不要用反引号）。

## 一、城市（R3.1，优先级最高：这是主视觉）

已完成：C1 米制窗格 + 室内映射、远景混均值、每段独立材质与 `uTierBase`、
底层店铺带（开合门/橱窗）、C3 湿面平面反射、C-B 地面水洼与涟漪、
车辆四件套、飞车楔形船体、雨棚与黑长条清理。

| 编号 | 项 | 参考实现 | 落点 | 预估 |
| --- | --- | --- | --- | --- |
| C4 | 车身 cube map：每 3 帧用一个小 CubeCamera 只拍街区（排除地面），车身反射霓虹 | MOTHLIGHT `car.js` | `CityTraffic.tsx` + 新 `CarReflectionProbe.tsx` | 0.5 天 |
| C5 | 解析灯池 + LED 路缘 + 程序化车道线/斑马线，全部进地面 shader | `shaders.js` 地面段 | `cityMaterials.ts` 路面补丁 | 0.5 天 |
| C6 | 雨改「相机回卷盒」：`mod(p - cameraPosition, box) - box/2 + cameraPosition`，雨丝不再原地循环 | `shaders.js` rain | `CityRain.tsx` | 0.5 天 |
| C7 | 行人：instanced + `aPart` 区分身体/左右腿/伞盖/伞杆，腿绕髋摆动、菲涅尔描边 | `city.js` crowd | 新 `Pedestrians.tsx` | 1 天 |
| C8 | 后处理：Sanitize(NaN→0, clamp) → Bloom → Grade(色散/暗角/颗粒) → Output | `main.js` post | `src/engine/fx/` | 0.5 天 |
| C-A | 立面剩余：竖向雨痕、街光 `exp(-y*0.1)` 高度衰减、屋顶水渍与女儿墙、霓虹镶边 | 同上立面段 | `cityMaterials.ts` 立面补丁 | 0.5 天 |
| C-B | 地面剩余：干路糊 / 水洼清（`blur = mix(0.032,0.006,puddle)`）的 4-tap 分级采样、雨水溅射环 | 同上地面段 | `WetReflection.tsx` + 路面补丁 | 0.5 天 |
| C-C | 氛围：光锥按视线削薄（`|dot(n,V)|^1.6`）、天空方向投影云、蒸汽 | 同上 | `CityGreybox.tsx` / 天空 | 0.5 天 |

## 二、自然（R3.3）

已完成：N1 手绘笔触地面（`paintCanvas.ts` + 地形三尺度采样）、河岸连贯曲线、
N3 积云改造、N4 岸线泡沫、N5 绘画感后期（`painterlyEffect.ts`）。

| 编号 | 项 | 要点 | 预估 |
| --- | --- | --- | --- |
| N2 | GPU 草环：四层相机跟随环、位置由世界格哈希决定、逐环随机淡出 | 同观感下草实例可减半，去 `GrassField` 的固定散布 | 1 天 |
| N6 | 远景：山体剪影分层 + 远处林带（低模锥体 instanced）、花海密度与色彩 | 对应参照图 `docs/refs/r3/nature-goal-meadow.jpg` | 0.5 天 |
| N7 | 水面色：浅滩偏青、深水偏蓝绿，岸边与泡沫过渡 | 与 N4 同一 shader | 0.5 天 |

## 三、水下（已收口，可选）

水面 1.35× 展台、水体浓度 0.08、光柱仅水下相机可见、海面改为细分平面。
可选：U4 珊瑚配色统一到参照图（粉橙紫黄）、U5 珊瑚/海草群落密度与分布再调一档。

## 四、太空（已收口，可选）

史瓦西零测地线 + 光子环 + 星点/星云已按反馈收敛。
可选：星云丝状细节（domain warping）、low 档步数去噪。

## 五、工程与交付

| 项 | 说明 | 预估 |
| --- | --- | --- |
| 结构 | `CityGreybox.tsx` 已 400+ 行，拆出「材质工厂 / 街道家具 / 标牌」三个文件 | 0.5 天 |
| 文档 | `docs/ACCEPTANCE.md` 的城市清单还是旧城市，按现状重写；回退点表补最近 8 个提交 | 0.5 天 |
| 性能 | 四场景各跑一次 high/medium，记录 DRAW / TRI / FPS，写入文档 | 0.5 天 |
| 交付 | README 快速开始与文档索引更新；`npm run build` 产物与静态托管说明 | 0.5 天 |

## 六、建议顺序

1. **城市 C5（地面配方补齐）→ C6（雨）→ C-C（氛围）**：三块一起做完，夜景观感会有一次明显跃迁；
2. **城市 C7（行人）→ C4（车身反射）**：补"活的"城市，行人是最划算的生机来源；
3. **城市 C8 + 结构拆分 + 文档**：收尾；
4. **自然 N2 → N6 → N7**：自然场景的第二轮；
5. 水下/太空只做可选微调。

## 七、避免重复踩的坑

- 改 `onBeforeCompile` 的字符串补丁后**必须 bump `customProgramCacheKey`**，否则页面复用旧程序（"删了积水还在"就是这么来的）。
- 材质里新建的 `uniforms` 必须写进 `material.userData.uniforms`，否则外部（滑条/useFrame）改不动它（"涟漪不动"）。
- three 的 `CircleGeometry` 是三角扇、没有径向细分；需要顶点位移的平面一律用 `PlaneGeometry(w,h,segX,segY)`。
- 屏幕空间体积光必须有世界坐标裁剪，否则会穿出水面/地面。
- 视觉上的"横条/长条"先 `grep` 找几何体，再怀疑 shader。
