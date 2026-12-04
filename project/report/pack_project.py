"""打包「只含代码」的工程包。

产物：<ROOT>/report/VIEW-三维场景实时渲染-工程包.zip
内容仅包含 React + Vite 一条构建/运行路径所需的文件：
    src/  public/  index.html  package.json  package-lock.json
    tsconfig*.json  vite.config.ts  README.md（运行说明 + 目录结构）

不打包：docs/ init/ report/ dist/ scripts/ .git .npm-cache node_modules，
以及仅为开发期服务的内容（GLSL 校验脚本、几何自检、占位资产生成器）。
package.json 在打包时按「运行所需」裁剪掉 check* 脚本与 glsl-parser 依赖。

用法：python report/pack_project.py [输出目录]
"""
from __future__ import annotations

import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DEST = Path(r"C:\Users\叶凯乐\Desktop\Tempwork")
ZIP_NAME = "VIEW-三维场景实时渲染-工程包.zip"

INCLUDE_TOP = [
    "index.html",
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "tsconfig.app.json",
    "tsconfig.node.json",
    "vite.config.ts",
]
INCLUDE_DIRS = ["src", "public"]
EXCLUDE_DIR_NAMES = {"node_modules", ".npm-cache", ".git", "__pycache__"}
EXCLUDE_SUFFIX = {".tsbuildinfo", ".log", ".pyc"}

README = """# VIEW · 三维场景实时渲染（工程包）

## 1. 运行说明

### 1.1 环境

- Node.js ≥ 20（推荐 22），npm ≥ 10
- 浏览器：Chrome / Edge 最新版（需要 WebGL2）
- 不依赖网络资源：模型、贴图、天空、云、星空全部为程序化生成

### 1.2 安装与启动

```bash
# 1) 安装依赖（首次约 2–3 分钟）
npm install

# 2) 启动开发服务器，浏览器打开 http://127.0.0.1:5173/
npm run dev
```

若 5173 端口被占用：

```bash
npx vite --host 127.0.0.1 --port 5173 --strictPort
```

（`--strictPort` 让端口占用时直接报错，避免静默换端口后打开的是旧页面。）

### 1.3 构建与预览

```bash
npm run build        # 生产构建，输出 dist/
npm run preview      # 本地预览构建产物
```

### 1.4 可用命令

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 开发服务器（热更新） |
| `npm run build` | 生产构建，输出 `dist/` |
| `npm run preview` | 预览构建产物 |

### 1.5 操作说明

| 操作 | 作用 |
| --- | --- |
| 左键拖动 / 滚轮 / 中键或右键拖动 | 旋转 / 缩放 / 平移 |
| `R` | 复位视角 |
| `D` | 打开或关闭右侧参数面板 |
| `Q` 或右上角「低 / 中 / 高」 | 切换画质档 |
| 首页 `←` `→` / `回车` | 切换场景卡片 / 进入场景 |

四个场景：海洋、自然、城市、黑洞。参数面板按语义分组，滑条与数值框双向同步。

## 2. 目录结构

```
VIEW/
├─ index.html             入口页（挂载 #root）
├─ package.json           依赖与运行脚本
├─ vite.config.ts         Vite 配置（仅 React 插件）
├─ tsconfig*.json         TypeScript 配置（strict）
├─ public/                程序化占位资源
│  ├─ assets/manifest.json  资产清单（运行时按需加载）
│  ├─ assets/models|textures|images
│  └─ favicon.svg / favicon.ico
└─ src/
   ├─ main.tsx            React 入口
   ├─ app/                路由、场景装配、场景注册表
   │  ├─ App.tsx
   │  ├─ SceneView.tsx
   │  ├─ useSceneRouter.ts
   │  └─ sceneRegistry.ts
   ├─ engine/             共享渲染基础设施（唯一 <Canvas> 在这里）
   │  ├─ SceneViewport.tsx    Canvas / DPR / 清屏色
   │  ├─ CameraController.tsx 轨道相机与复位
   │  ├─ DioramaBase.tsx      博物馆展台
   │  ├─ StageLight.tsx       主光与阴影
   │  ├─ ViewportEnvironment.tsx 程序化环境光（IBL）
   │  ├─ ScenePostFx.tsx      后处理链
   │  ├─ MetricsProbe.tsx     FPS / DRAW / TRI 探针
   │  ├─ assets/assetPipeline.tsx 资产清单与占位加载
   │  ├─ diorama/            展台几何工具
   │  ├─ fx/                 后处理 Effect（调色、绘画感等）
   │  └─ shaders/noise.ts    噪声 GLSL 库
   ├─ components/         首页与场景 UI
   │  ├─ home/            HomePage / SceneCard / SceneSelector / HeroPlanet
   │  └─ scene/           HUD / SceneParamPanel / LoadingScreen / ErrorBoundary
   ├─ scenes/             四个自包含场景（config.ts + Scene.tsx + 组件 + 着色器）
   │  ├─ underwater/      海洋
   │  ├─ nature/          自然
   │  ├─ city/            城市
   │  └─ space/           黑洞
   ├─ types/scene.ts      唯一的类型与参数契约
   └─ styles/global.css   全站样式
```

每个场景目录的固定结构：

```
scenes/<scene>/
├─ config.ts        场景元数据 + 参数表（面板与 uniform 的唯一来源）
├─ Scene.tsx        场景装配（读参数 → 建材质 → 组织组件）
├─ components/      场景内组件（地形、水体、鱼群、建筑、交通……）
├─ shaders/         自管着色器（如有）
└─ terrain.ts 等    该场景的解析几何/噪声工具
```

## 3. 关于 VIEW

### Exploring Real-Time Worlds

**VIEW** 是一个基于 Three.js 构建的实时 3D 场景展示项目，尝试将计算机图形学中的渲染技术与沉浸式视觉表达结合起来，探索实时渲染技术在风格化场景创作中的表现力。

### Tech Stack

- **React** — 页面结构与交互界面
- **TypeScript** — 类型系统与工程组织
- **Vite** — 开发环境与构建工具
- **Three.js** — 3D 场景、几何体、材质与渲染
- **React Three Fiber** — React 生态下的 Three.js 场景管理
- **GLSL / WebGL** — 自定义着色器与实时视觉效果

### Inspirations

VIEW 的视觉探索参考了多个优秀的实时 3D 与数字艺术项目：

- **Tidebell & MOTHLIGHT / Vesper-9** — 参考其具有叙事感的沉浸式场景表达。
  <https://github.com/hahaliu1029/fable5.2demo>
- **Painted Valley** — 参考其风格化自然地貌与色彩氛围。
  <https://git.patch.gg/blendi/painted-valley>
- **Petalwake** — 参考其自然主题的视觉设计与交互体验。
  <https://github.com/jjcm/petalwake>
- **Gargantua** — 参考其黑洞、引力透镜与宇宙视觉效果的实现思路。
  <https://arxiv.org/abs/1502.03808>（《星际穿越》中 Gargantua 引力透镜成像的公开论文）

这些作品为项目提供了视觉与技术上的灵感。VIEW 在此基础上进行独立设计与实现，探索属于自己的场景语言。

---

**A playground for graphics, motion and imagination.**  
让技术成为构建数字世界的工具。
"""


def slim_package_json() -> bytes:
    """裁剪 package.json：只保留 React + Vite 一条路径所需的脚本与依赖。"""
    data = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    scripts = data.get("scripts", {})
    keep_scripts = {k: v for k, v in scripts.items() if k in {"dev", "build", "preview"}}
    data["scripts"] = keep_scripts

    dev = data.get("devDependencies", {})
    dev.pop("@shaderfrog/glsl-parser", None)
    data["devDependencies"] = dev
    return (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def main() -> None:
    dest_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_DEST
    dest_dir.mkdir(parents=True, exist_ok=True)

    tmp_zip = ROOT / "report" / ZIP_NAME
    written = 0
    raw = 0

    with zipfile.ZipFile(tmp_zip, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for name in INCLUDE_TOP:
            src = ROOT / name
            if not src.exists():
                continue
            data = slim_package_json() if name == "package.json" else src.read_bytes()
            zf.writestr(f"VIEW/{name}", data)
            written += 1
            raw += len(data)

        readme = README.encode("utf-8")
        zf.writestr("VIEW/README.md", readme)
        written += 1
        raw += len(readme)

        for d in INCLUDE_DIRS:
            base = ROOT / d
            if not base.exists():
                continue
            for path in sorted(base.rglob("*")):
                if path.is_dir():
                    continue
                parts = path.relative_to(ROOT).parts
                if any(p in EXCLUDE_DIR_NAMES for p in parts):
                    continue
                if path.suffix in EXCLUDE_SUFFIX or path.name.startswith("~$"):
                    continue
                data = path.read_bytes()
                zf.writestr(f"VIEW/{path.relative_to(ROOT).as_posix()}", data)
                written += 1
                raw += len(data)

    size_mb = tmp_zip.stat().st_size / 1024 / 1024
    print(f"zip: {tmp_zip}  files={written}  raw={raw/1024:.0f} KB  zipped={size_mb*1024:.0f} KB")
    target = dest_dir / ZIP_NAME
    target.write_bytes(tmp_zip.read_bytes())
    print(f"copied: {target}")


if __name__ == "__main__":
    main()
