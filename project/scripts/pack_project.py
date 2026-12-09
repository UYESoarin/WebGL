"""把工程打包成交付 zip（只含能跑起来的一条 React 构建路径）。

用法：
    python scripts/pack_project.py <输出 zip 路径>

包含：index.html / 裁剪后的 package.json / vite+ts 配置 / src / public / README.md
排除：node_modules、.npm-cache、dist、docs、init、report、.git、.tmp*、scripts、
      .assets-nature 以及所有缓存与中间产物。
"""

from __future__ import annotations

import json
import os
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

INCLUDE_FILES = [
    "index.html",
    "vite.config.ts",
    "tsconfig.json",
    "tsconfig.app.json",
    "tsconfig.node.json",
    "README.md",
]
INCLUDE_DIRS = ["src", "public"]

READ_ONLY_SCRIPTS = {"dev", "build", "preview", "typecheck"}

SKIP_DIR_NAMES = {
    "__pycache__",
    ".vite",
    "node_modules",
    ".git",
    ".npm-cache",
}
SKIP_SUFFIX = (".pyc", ".map", ".DS_Store", ".tmp")

README = """# VIEW · 三维场景实时渲染（工程包）

浏览器端实时渲染 Demo：海洋 / 自然 / 城市 / 黑洞四个可交互场景，
React 19 + TypeScript + Vite + three.js（React Three Fiber）。

## 1. 运行说明

环境要求：Node.js >= 20（推荐 22）、npm >= 10；浏览器需支持 WebGL 2
（Chrome / Edge / Firefox 近两年的版本均可）。

```bash
npm install          # 首次安装依赖，约 1-3 分钟
npm run dev          # 开发服务器，默认 http://localhost:5173
npm run build        # 生产构建，输出到 dist/
npm run preview      # 本地预览构建产物
npm run typecheck    # 仅做 TypeScript 类型检查
```

打开首页后：方向键 ←/→ 切换场景卡片、回车进入；也可直接点击卡片。

场景内操作：

| 操作 | 作用 |
| --- | --- |
| 鼠标左键拖动 | 旋转视角 |
| 中键 / 右键拖动 | 平移视点 |
| 滚轮 | 缩放（限制在 5-90 单位） |
| R | 复位视角（瞬移回默认机位） |
| D | 打开 / 关闭右侧参数面板 |
| Q 或右上角「低/中/高」 | 切换画质档 |

参数面板里的滑条与数值框双向同步，改动即时生效，不需要重启场景。

## 2. 目录结构

```
VIEW/
├── index.html                  # 单页入口（挂载 #root）
├── package.json                # 依赖与四条 npm 脚本
├── vite.config.ts              # 仅保留 react 插件（分包策略见下）
├── tsconfig.json / tsconfig.node.json
├── README.md                   # 本文件
├── public/
│   ├── favicon.svg
│   ├── fonts/                  # 自托管字体（Space Grotesk / JetBrains Mono / Sora）
│   ├── assets/images/scenes/   # 首页场景卡片图（毛玻璃处理后的实机截图）
│   └── models/                 # 外部低模资产（FBX / GLB）
│       ├── cyberpunk-car.glb   # 城市：低模警车
│       ├── street-lamp.glb     # 城市：路灯
│       └── nature/             # 自然：树干 / 植物 / 岩石等 11 个 FBX
└── src/
    ├── main.tsx                # 入口：字体样式 -> 全局样式 -> App
    ├── App.tsx                 # 路由（History API）+ 场景懒加载
    ├── app/                    # sceneRegistry（元数据 + 动态 import）/ 状态机 / 视口装配
    ├── engine/                 # 唯一 Canvas、相机控制、展台、灯光、后期、噪声库、性能探针
    ├── components/             # 首页、HUD、参数面板、加载与错误边界
    ├── scenes/                 # 四个自包含场景
    │   ├── underwater/         # 海洋：焦散 / 体积光 / 海面 / 鱼群 / 珊瑚
    │   ├── nature/             # 自然：SDF 地形 / 草场 / 树冠 / 体积云
    │   ├── city/               # 城市：路网 / 立面 / 湿地反射 / 霓虹
    │   └── space/              # 黑洞：零测地线光线步进
    ├── types/scene.ts          # 类型与参数契约
    └── styles/                 # global.css / fonts.css
```

## 3. 说明

- `vite.config.ts` 只保留 `react()`：手写 `manualChunks` 会让 three 这类共享模块被
  反向挂回入口，实测首屏静态体积从 202 KB 涨到 1.17 MB；分包靠路由级 `lazy()` 边界完成。
- `public/models/` 内为第三方低模资产（来自公开资源站），仅用于课程演示；
  如需商用请自行核对原始许可。
- 本项目的美术资源以程序化生成为主（地形、植被分布、建筑窗格、云、星空、贴图），
  因此仓库内没有大型贴图集。
"""


def nice_size(n: int) -> str:
    for unit in ("B", "KB", "MB"):
        if n < 1024 or unit == "MB":
            return f"{n:.1f} {unit}"
        n /= 1024
    return f"{n:.1f} MB"


def trimmed_package_json() -> bytes:
    with open(os.path.join(ROOT, "package.json"), encoding="utf-8") as fh:
        pkg = json.load(fh)
    pkg["scripts"] = {k: v for k, v in pkg["scripts"].items() if k in READ_ONLY_SCRIPTS}
    deps = pkg.get("devDependencies", {})
    deps.pop("@shaderfrog/glsl-parser", None)
    pkg["devDependencies"] = deps
    return (json.dumps(pkg, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def should_skip(rel: str) -> bool:
    parts = rel.replace("\\", "/").split("/")
    if any(p in SKIP_DIR_NAMES for p in parts):
        return True
    return rel.endswith(SKIP_SUFFIX)


def collect() -> list[tuple[str, str]]:
    """返回 [(归档内相对路径, 磁盘绝对路径)]，另加两枚内存文件由调用方处理。"""
    items: list[tuple[str, str]] = []
    for name in INCLUDE_FILES:
        path = os.path.join(ROOT, name)
        if os.path.isfile(path):
            items.append((name, path))
    for folder in INCLUDE_DIRS:
        base = os.path.join(ROOT, folder)
        for dirpath, dirnames, filenames in os.walk(base):
            dirnames[:] = [d for d in dirnames if d not in SKIP_DIR_NAMES]
            for fn in filenames:
                abs_path = os.path.join(dirpath, fn)
                rel = os.path.relpath(abs_path, ROOT).replace("\\", "/")
                if should_skip(rel):
                    continue
                items.append((rel, abs_path))
    return sorted(items)


def main() -> int:
    if len(sys.argv) < 2:
        print("usage: python scripts/pack_project.py <out.zip>")
        return 2
    out_zip = os.path.abspath(sys.argv[1])
    items = collect()

    with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        zf.writestr("package.json", trimmed_package_json())
        zf.writestr("README.md", README)
        for rel, abs_path in items:
            if rel in ("package.json", "README.md"):
                continue
            zf.write(abs_path, rel)

    total_raw = sum(os.path.getsize(p) for _, p in items) + len(README)
    print(f"zip   : {out_zip}")
    print(f"files : {len(items) + 2}")
    print(f"raw   : {nice_size(total_raw)}")
    print(f"packed: {nice_size(os.path.getsize(out_zip))}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
