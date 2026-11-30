# VIEW · 场景实时渲染实践

四个独立的三维场景，一条共享的实时渲染管线。每个场景都是一件放在「博物馆展台」上的微缩切片：正方体底座 + 很薄的地基剖面 + 按主题生成的地形/物体，由同一个共享 Canvas 渲染、同一套相机与后处理链呈现。

> 技术栈：React 19.1 · TypeScript · Vite 8 · three.js r187 · @react-three/fiber 9 · @react-three/postprocessing
> 全部视觉资源**程序化生成**（fBm 地形、CanvasTexture、着色器天空），无外部贴图/模型依赖。

---

## 快速开始

```bash
cd project
npm install --cache ./.npm-cache     # 本机 npm 缓存目录在沙箱外，必须重定向
npm run dev -- --host 127.0.0.1 --port 5173
```

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 开发服务器（Vite） |
| `npm run build` | 类型检查 + 生产构建（`tsc -b && vite build`） |
| `npm run preview` | 预览构建产物 |
| `npm run check` | `tsc -b` + `scripts/check-glsl.mjs`（GLSL 语法 + 维度启发式） |

## 交互

| 操作 | 效果 |
| --- | --- |
| 左键拖动 | 旋转视角 |
| 中键 / 右键拖动 | 平移 |
| 滚轮 | 缩放 |
| `R` | 复位视角 |
| `D` | 打开/关闭参数面板 |
| 首页 `←` `→` | 切换场景卡片 |
| 首页 `↵` | 进入当前场景 |

调试开关：`?fx=off|bloom,color`（逐项关后处理）、`?solo=<part>` / `?hide=<part>`（单部件显示）、`?debug=1`（左下角调试面板）。

## 四个场景

| 场景 | 核心技术 |
| --- | --- |
| 水下 Deep Sea | 展台地形 + 焦散（`onBeforeCompile` 片元补丁）+ 体积吸收 + 丁达尔光束 + Boids 鱼群（网格分桶 + InstancedMesh）+ 海雪 |
| 自然 Stylized Nature | fBm 地形 + 崖壁台阶化 + 顶点色分层 + 程序化卷云天空 + 三层云海 + 峰间云团 + 河谷水面（菲涅尔）+ 风动植被 |
| 城市 Neon City | 五类建筑形态（InstancedMesh）+ 窗户片元补丁 + 檐口灯带 + 霓虹招牌（CanvasTexture）+ 自管地面材质（积水/涟漪/车道线）+ 空中环线与飞车 + 雨 |
| 太空 Black Hole | 全屏史瓦西零测地线 raymarch（速度 Verlet / 自适应步长 / 多重穿盘成像）+ 多普勒增亮 + 程序化星空（星等/色温/闪烁）+ Bloom |

## 文档索引

| 文档 | 内容 |
| --- | --- |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | 目录职责、路由与状态机、Canvas 装配顺序、历史事故与设计修正、参数系统、质量档 |
| [`docs/SHADERS.md`](docs/SHADERS.md) | 每个效果的「数学 → 代码锚点 → 参数 → 性能/陷阱」，面向想学/想改/答辩讲解 |
| [`docs/ACCEPTANCE.md`](docs/ACCEPTANCE.md) | 验收清单（全局 + 四场景 + 性能）与回退点表 |
| [`docs/PLAN_PHASE4.md`](docs/PLAN_PHASE4.md) | Phase 4 的计划与每个 Sprint 的实施记录（含与计划的差异） |
| [`docs/PROGRESS.md`](docs/PROGRESS.md) | 逐条工作记录与当前可运行状态 |
| [`docs/RESOURCES.md`](docs/RESOURCES.md) | 外部资源获取/导入清单（由用户执行），含「程序化 vs 导入」决策指南 |
| [`docs/BACKLOG.md`](docs/BACKLOG.md) | 已知问题、技术债、UI 待办 |
| [`docs/ASSET_CREDITS.md`](docs/ASSET_CREDITS.md) | 资源来源与许可登记 |
| [`docs/effects/`](docs/effects) | 各场景的效果设计说明与深化方案 |

## 目录结构

```
project/
├─ src/
│  ├─ app/        入口、路由、状态机、场景注册
│  ├─ engine/     共享渲染基础设施（唯一 Canvas、相机、展台、后处理、噪声）
│  ├─ components/ 首页与场景 HUD/参数面板/加载与错误
│  ├─ scenes/     四个自包含场景（Scene.tsx / config.ts / components / shaders）
│  ├─ types/      唯一的契约文件
│  └─ styles/     全局样式
├─ docs/          见上方索引
└─ scripts/       check-glsl.mjs（开发期着色器校验）
```

## 已知约束

- **只有一个共享 Canvas**，切场景不重建 WebGL 上下文；
- `react` / `react-dom` 精确锁定 `19.1.10`（19.3 的 Activity 桥与 R3F 9.8.2 存在兼容问题，见 `docs/BACKLOG.md` B4）；
- 不使用 StrictMode（避免 dev 下双挂载导致资源提前 dispose）；
- 后处理 `multisampling` 固定为 0（MSAA 与 Bloom 的 half-float RT 在某些驱动上产出垃圾帧缓冲）；
- 无实时阴影贴图：用「底面接触暗化 + 顶点色 + 展台 AO」表达体积关系。
