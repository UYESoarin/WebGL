# VIEW · 场景实时渲染实践

四个独立的三维场景，一条共享的实时渲染管线。每个场景都是一件放在「博物馆展台」上的微缩切片：正方体底座 + 很薄的地基剖面 + 按主题生成的地形/物体，由同一个共享 Canvas 渲染、同一套相机与后处理链呈现。

> 技术栈：React 19.1 · TypeScript · Vite 8 · three.js r187 · @react-three/fiber 9
> 视觉以**程序化生成为主**（fBm 地形、CanvasTexture、着色器天空/云/水面）；
> 收尾阶段引入了少量外部低模（路灯、赛博车、自然植被与岩石），来源与许可见 `docs/assets/ASSET_REGISTER.md`。

---

## 快速开始

```bash
npm install
npm run dev          # http://localhost:5173
```

> 交付包（解压后只有一条 React 构建路径）由 `scripts/pack_project.py` 生成：
> `python scripts/pack_project.py VIEW-三维场景实时渲染-工程包.zip`。

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 开发服务器（Vite） |
| `npm run build` | 类型检查 + 生产构建（`tsc -b && vite build`） |
| `npm run preview` | 预览构建产物 |
| `npm run check` | `tsc -b` + `scripts/check-glsl.mjs`（GLSL 语法 + 维度启发式）+ 城市路网几何自检 |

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

画质档：右上角「低 / 中 / 高」三档（HUD 或 `Q` 键切换），影响阴影分辨率、后处理、植被与雨量等数量级；调试用的 URL 开关已在收尾时移除。

## 四个场景

| 场景 | 核心技术 |
| --- | --- |
| 海洋 Ocean | 展台地形 + 焦散（`onBeforeCompile` 片元补丁）+ 体积吸收 + 丁达尔光束 + Boids 鱼群（网格分桶 + InstancedMesh）+ 海雪 |
| 自然 Nature | 对角 S 形河道（分段二次曲率）+ 崖壁（倒石锥/岩层条带/竖向冲沟）+ 顶点色分层 + 程序化卷云天空 + 分层云团 + 河谷水面（菲涅尔 + 雾）+ 风动植被（球法线树冠 / 实例化草叶 / 外部低模灌木与岩石） |
| 城市 City | 五类建筑形态（InstancedMesh）+ 窗户片元补丁 + 檐口灯带 + 霓虹招牌（CanvasTexture）+ 自管地面材质（积水/涟漪/车道线）+ 空中环线与飞车 + 雨 |
| 黑洞 Black Hole | 全屏史瓦西零测地线 raymarch（速度 Verlet / 自适应步长 / 多重穿盘成像）+ 多普勒增亮 + 程序化星空（星等/色温/闪烁）+ Bloom |

## 文档索引

完整分类索引见 [`docs/README.md`](docs/README.md)。最常用的四份：

| 文档 | 内容 |
| --- | --- |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | 分层与单向依赖、路由与状态机、Canvas 装配顺序、参数系统、画质档、历史事故表；**第 8 节是效果实现索引**（每个效果：一句话原理 + 文件 + 符号名） |
| [`docs/RESOURCES.md`](docs/RESOURCES.md) | 资源归属与「零外部资源」说明、待采购清单（规格/路径/接入点）、`docs/ASSET_PIPELINE.md` 的导入流程 |

参考项目拆解（可迁移结论，不是源码）在 `docs/refs/`：`mothlight.md`（霓虹城市）、`painted-valley.md`（风格化自然）、`r3-references.md`（R3 排期与三场景目标图）。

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

## 资产声明

`public/models/**`（赛博车、路灯、自然植被与岩石的低模）与 `public/assets/images/scenes/*.jpg`（四张场景卡片图）
为**第三方资产，仅用于本课程演示**，不随本项目授权分发。若要公开或商用，删除这两个目录即可：
代码会自动回退到程序化占位（`useFbxGeometry` 有 `null` 分支），场景仍可正常运行。

## 已知约束

- **只有一个共享 Canvas**，切场景不重建 WebGL 上下文；
- `react` / `react-dom` 精确锁定 `19.1.10`（19.3 的 Activity 桥与 R3F 9.8.2 存在兼容问题，见 `docs/ARCHITECTURE.md` 事故 7.8）；
- 不使用 StrictMode（避免 dev 下双挂载导致资源提前 dispose）；
- 后处理 `multisampling` 固定为 0（MSAA 与 Bloom 的 half-float RT 在某些驱动上产出垃圾帧缓冲）；
- 无实时阴影贴图：用「底面接触暗化 + 顶点色 + 展台 AO」表达体积关系。

- [docs/ASSET_PIPELINE.md](docs/ASSET_PIPELINE.md)：资产导入与统一材质流程
