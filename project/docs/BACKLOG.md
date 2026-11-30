# VIEW 待办与已知问题

> 用途：集中记录「不影响功能正确性、但需要排期处理」的事项。规则：**任何一条被处理时，都要在 `docs/PROGRESS.md` 里有对应记录**；修 bug 不允许改这里来"消失"，只能标记 Done 并写明提交。

---

## A. UI / UX 优化（用户已明确要求，排期后置）

### A1. 主页面
- [ ] 字体：统一引入至少 1 套西文 + 1 套中文无衬线字体（当前用系统栈），标题与正文建立明确字号阶梯
- [ ] Hero 区：增加轻量动态元素（如缓慢漂浮的粒子/渐变光斑，纯 CSS 即可），避免大面积纯色
- [ ] 场景卡片：hover/active 反馈细化（抬升、光晕、边框高亮、缩略图轻微缩放），四场景色板统一为 design token
- [ ] 布局与留白：统一间距刻度（4/8/12/16/24/32/48），限制正文最大宽度，移动端栅格重排
- [ ] 文案：每张卡片补充一句"这个场景演示什么原理"，为后续讲解页做铺垫

### A2. 场景页 HUD
- [ ] HUD 视觉重做：半透明玻璃面板、分组、图标；当前为纯文字按钮
- [x] 场景参数面板（`SceneConfig.params` → zustand → HUD `D` 键面板）✅ 已接入（样式仍可优化，见 BACKLOG A2）
- [ ] 帧率 / drawcall / 三角形数 的实时性能指示器（`debugEnabled` 已预留）
- [ ] 加载体验：骨架屏 + 阶段提示（当前只有 spinner）
- [ ] 快捷键说明的弹出层（当前常驻在角落）

### A5. 太空吸积盘接缝（用户反馈，2026-11-24，🈶 明确修复方案）
- 现象：吸积盘在 −X 一侧有一条扇形硬边（噪声被刀切）。
- 根因：`src/scenes/space/components/AccretionDisk.tsx` 的片元用 `vec2(angle*2.4, r*1.35)` 采样值噪声，而 `angle=atan(z,x)` 在 `±π` 处跳变，**噪声域不以 2π 为周期** → 采样值突变。与几何、UV、贴图无关。
- 修复：把角度输入换成 `vec2(cos(angle), sin(angle))`（天然 2π 周期），旋臂流动改为角度偏移；方案对比见 `docs/effects/space.md` S0。
- 状态：**尚未修复**，代码未改动（用户已确认今日收工）。

### A6. 背景与光照：天空盒 / IBL（用户反馈，2026-12-01）
- 现状：水下/城市用 `src/engine/Backdrop.tsx` 的三段渐变穹顶占位；自然为程序化天空；全场景光照仍是「ambient + 平行光 + 少量点光」。
- 目标：换成 HDR 环境贴图 + `<Environment>`（PMREM）做 IBL，让金属/湿地面/水下折射有可信的环境反射；天空盒本身参与光照。
- 接入点：`src/engine/Backdrop.tsx`（替换为 `<Environment files=... />` + 保留纯色 fallback）、各 `Scene.tsx` 的光照段落。
- 资源：见 `docs/RESOURCES.md`（R4 环境 HDR / R10 天空 HDR）。
- 状态：**待做**（等用户准备 HDR 资源；不导入资源时保持程序化占位）。

### A7. 展台「地表细节」与纯色阶段（用户反馈，2026-12-01）
- 现状：按要求先只做**纯色**展台（底座 pedestalColor / 地表 groundColor / 剖面 cutColor 三个纯色），
  地表纹理、颗粒、湿润等细节留到后续。
- [x] 修复「地表颜色空洞」：成因是展台在 `surfaceY` 处加了一块平顶兜底面，把河谷/沙丘低洼处盖成深色平板；
  已移除该平面，并让侧壁沿边分段数与地形网格一致（`stage.edgeSegments`）避免透光细缝。
- 目标：地表材质（沙/草/沥青贴图或程序化三平面映射）、剖面岩层纹理、底座倒角与接触阴影。
- 接入点：`src/engine/diorama/DioramaBase.tsx`（`groundColor`/`cutColor` → 材质）、各场景地形模块的 `create*Geometry` 顶点色。

### A4. 场景视觉深化（用户反馈，2026-11-24）
- [ ] 水下：缺少模型占位 → 海底生态与地貌初看不足、色彩偏单调、海床起伏不明显。方案：**地形保持程序化 + 新增实例化生态道具**（岩石/珊瑚/海草），决策依据见 `docs/RESOURCES.md` §1.5 与 R8
- [ ] 自然：植被为纯色几何、无阴影/水面；城市：无 Bloom、湿地面无真实反射；太空：无引力透镜——均已在各 `docs/effects/*.md` 的深化方案中列出，等用户按兴趣选做
- [ ] 四个场景的 UI 参数面板样式与分组可读性待统一（随 A2 HUD 重做一起处理）

### A3. 交互反馈
- [ ] 页面/场景切换过渡（淡入淡出、遮罩擦除），需与状态机的 `entering`/`disposing` 两个状态配套启用
- [ ] 按钮的 disabled / loading 态
- [ ] 移动端触摸手势说明与适配

---

## B. 已知警告与技术债

### B1. `THREE.Clock: This module has been deprecated. Please use THREE.Timer instead.`（⚠️ 上游，暂不处理）
- **来源**：`@react-three/fiber@9.8.2` 内部 `node_modules/@react-three/fiber/dist/events-e51d7528.esm.js:1207` → `clock: new THREE.Clock()`；three r187 起 `Clock` 标记为 deprecated 并建议改用 `Timer`。**不是我们的代码**。
- **影响**：仅一条启动期 console 警告，不影响渲染与性能。
- **处理原则**：不做 `console.warn` 过滤（本项目约定「不吞异常/警告」，避免掩盖真问题）。等待 fiber 上游改用 `THREE.Timer` 后升级即可。
- **备选（不推荐）**：把 `three` 降到 `0.186.x` 可消除该警告，但会牺牲 r187 的渲染改进，且升级时又会回来。

### B2. `/favicon.ico` 404（✅ 已修）
- 已在 `public/` 提供 `favicon.svg` + 多尺寸 `favicon.ico`（16/24/32/48/64，Pillow 生成），并在 `index.html` 声明 `<link rel="icon">`。
- 结论：这属于**资源级 404，不是应用错误**；之前直接访问 `/scene/:id` 时看到的"报错"就是它。

### B6. 参数默认值的可玩性校准（记录）
- 水下焦散默认值已按用户反馈下调（`causticsScale` 0.32 / `causticsIntensity` 0.8）；其余场景默认值（雾密度、植被密度、霓虹强度等）为「可运行基线」，等用户实测后逐项校准。
- 原则：默认值服务于「首次进入的观感」，调参空间留给 `D` 面板。

### B3. 主 chunk 体积（1.14 MB / gzip 314 kB）
- 现状：`three` + `fiber` + `drei` 全在主 chunk，构建有 >500 kB 警告。
- 计划：`manualChunks`/`codeSplitting` 把 `three` 与 `react` 拆成独立 vendor chunk（首屏只加载壳），并在场景页 `import()` 时预取。

### B4. React 版本锁定
- `react`/`react-dom` 精确锁定 `19.1.10`（`@types/react` 19.1.17）。原因见 `BLACK_SCREEN_REPORT.md`：诊断期用于排除 R3F 的 `<Activity>` 桥（React ≥19.2 才启用）。
- 该桥与本项目已修复的黑屏 bug **无因果关系**；若后续需要升级到 19.3，可自由升级，只需回归四个场景 + 相机 + 返回。

### B5. dev 工具链与参考原型不同
- 本项目：`vite 8.3.8` / `@vitejs/plugin-react 6.3.0` / `typescript 7.0.2`；参考原型：`vite ^6` / `plugin-react ^4` / `ts ~5.7`。
- 原因：vite 6 依赖的 `esbuild` 需要 postinstall 脚本，而本机沙箱禁止 npm 安装脚本 `spawn`（`EPERM`），装不上。**不要为此改回 vite 6**。

---

## C. 部署与工程
- [ ] SPA 深链接：`/scene/:id` 依赖服务器 fallback 到 `index.html`。`vite preview` 与 dev server 已内置；若部署到静态托管（GitHub Pages / nginx），需配置 `try_files $uri /index.html`。
- [ ] 增加 `docs/TEST_REPORT.md`（`init/docs/TEST_REPORT_TEMPLATE.md` 结构）并在每次验收时填写。
- [ ] 增加性能基线：进入场景后 5s 的平均 FPS、首帧耗时、显存占用。
- [ ] CI：`npm run typecheck` + `npm run build`（当前只有本机脚本）。

---

## D. 效果实现（主线，优先于 A）

见 `init/instruction/02~05`。当前阶段：Phase 2 水下场景。

## E. 开发环境问题与规避（记录一次实际踩坑）

### E1. 多文件同时改动后 dev 报 `XXX is not defined`（Vite 转换缓存陈旧）
- 现象：一次批量改动多个模块后，浏览器控制台报 `CITY_HALF is not defined`，场景加载失败；但源码中该常量既有定义也有 import，`tsc`/`vite build` 均通过。
- 根因：`node_modules/.vite` 里的转换结果与 HMR 增量更新在多文件同时改动时对不上，dev server 输出了「引用存在、import 被吞掉」的旧模块，属于缓存问题而非源码问题。
- 处理：`rm -rf node_modules/.vite` 后重启 `npx vite --host 127.0.0.1 --port 5173`，浏览器 `Ctrl+Shift+R` 强刷。此后核对方式：`curl <dev>/src/... | grep -c "import.*IDENT"` 应与源码引用次数一致。
- 预防：批量改多文件时，改完先重启 dev server 再验收，避免把缓存问题误判为代码 bug。

### E2. 城市场景整屏纯白 / 纯黑（EffectComposer MSAA + Bloom 组合）
- 现象：`/scene/city` 默认视角整屏纯白（偶尔纯黑），把相机拖到展台下方仰视才能看到场景；控制台无任何报错。
- 二分过程（保留在代码里，作为长期排查开关）：
  - `?fx=off` 整条后处理关闭 → 正常；`?fx=bloom`（只关 Bloom）→ 正常；`?fx=msaa`（只关多重采样）→ 正常；`?fx=color,vignette,msaa`（只留 Bloom、无 MSAA）→ 正常；`?fx=color,vignette`（Bloom + MSAA）→ 异常。
- 根因：本机 Chromium + D3D11 后端上，`EffectComposer` 的 `multisampling=4` 与 Bloom 的 half-float 渲染目标组合会产出未初始化的垃圾帧缓冲（表现为整屏纯白/纯黑），与场景内容无关。
- 处理：`src/engine/fx/ScenePostFx.tsx` 的 `multisampling` 恒为 `0`；抗锯齿由 `Canvas` 的 `gl.antialias`（`?fx=off` 时）与后处理管线承担，需要更高质量时后续接 SMAA/FXAA。
- 附带修复（本轮一起提交）：`useSceneRouter` 的 `pushState` 曾把 `?fx=` / `?solo=` / `?debug=` 等 query 抹掉，导致排查参数长期不生效；`?debug=1` 调试面板可显示 canvas 尺寸/位置、metrics、相机与 WebGL 状态。
