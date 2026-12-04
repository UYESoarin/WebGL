"""打包工程（含运行说明），并拷到桌面 Tempwork。

用法：python report/pack_project.py
产物：<dest>/VIEW-三维场景实时渲染-工程包.zip
"""
from __future__ import annotations

import os
import sys
import zipfile
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEST_DIR = Path(r"C:\Users\叶凯乐\Desktop\Tempwork")
ZIP_NAME = "VIEW-三维场景实时渲染-工程包.zip"

# 工程包只放「跑起来需要的东西」：源码 + 静态资源 + 校验脚本 + 配置。
# 开发文档（docs/）、选题存档（init/）、报告（report/）、构建产物（dist/）都不入包。
INCLUDE_TOP = [
    "index.html",
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "tsconfig.app.json",
    "tsconfig.node.json",
    "vite.config.ts",
]
INCLUDE_DIRS = ["src", "public", "scripts"]
EXCLUDE_DIR_NAMES = {"node_modules", ".npm-cache", ".git", ".tmp-chrome"}

RUN_MD = """# 运行说明（VIEW · 三维场景实时渲染）

## 1. 环境

- Node.js ≥ 20（推荐 22），npm ≥ 10
- 浏览器：Chrome / Edge 最新版（需要 WebGL2）
- 无需联网、无需任何美术资源：所有模型与贴图都是程序化生成的

## 2. 安装与启动

```bash
# 1) 安装依赖（约 2–3 分钟）
npm install --cache ./.npm-cache

# 2) 开发模式启动，浏览器打开 http://127.0.0.1:5173/
npm run dev
```

如果 5173 端口被占用：

```bash
npx vite --host 127.0.0.1 --port 5173 --strictPort
```

（`--strictPort` 的作用是端口占用时直接报错，而不是静默换端口导致你打开的是旧页面。）

## 3. 不装依赖也能看

`dist/` 是已经构建好的生产版本。任意静态服务器指向它即可：

```bash
npx vite preview --outDir dist      # 或
python -m http.server 8080 -d dist  # 然后打开 http://127.0.0.1:8080/
```

注意：直接双击 `dist/index.html`（file://）不行，浏览器会拦截 ES module 的跨源加载。

## 4. 命令一览

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 开发服务器（热更新） |
| `npm run check` | 类型检查 + GLSL 校验 + 城市路网几何自检 |
| `npm run build` | 生产构建，输出 `dist/` |
| `npm run preview` | 预览构建产物 |
| `npm run check:glsl` | 只跑 GLSL 校验（32 个着色器单元） |
| `npm run check:plan` | 只跑城市几何自检（并重新生成俯视规划图） |

## 5. 操作

| 操作 | 作用 |
| --- | --- |
| 左键拖动 / 滚轮 / 中键或右键拖动 | 旋转 / 缩放 / 平移 |
| `R` | 复位视角 |
| `D` | 打开或关闭右侧参数面板 |
| `Q` 或右上角「低 / 中 / 高」 | 切换画质档 |
| 首页 `←` `→` / `↵` | 切换场景卡片 / 进入场景 |

四个场景：海洋、自然、城市、黑洞。每个场景的参数面板都按语义分组，可直接拖动或输入数值。

## 6. 目录

```
src/app/         入口、路由、场景注册与装配
src/engine/      唯一 Canvas、相机、展台、光照、后处理、噪声库、性能探针
src/components/  首页与 HUD / 参数面板 / 加载与错误边界
src/scenes/      四个自包含场景（config.ts + Scene.tsx + components/ + shaders/）
src/types/       唯一契约文件 scene.ts
scripts/         GLSL 校验、城市几何自检、占位资产生成
docs/            架构、验收、过程台账、资源、参考拆解（入口 docs/README.md）
report/          实验报告（docx）与生成脚本
init/            选题阶段的总设计与启动指令（历史存档）
dist/            已构建的生产版本
```

## 7. 常见问题

- **画面全黑**：先看浏览器控制台是否有 shader 编译错误——本项目多数黑屏是着色器编译失败导致的。
- **改了 shader 画面没变**：`Ctrl+Shift+R` 强制刷新；仍不行则删除 `node_modules/.vite` 再启动。
- **帧率低**：切到「低」画质档，或在参数面板里把景深强度调 0。
- **npm 报缓存目录权限**：确保命令带 `--cache ./.npm-cache`（本机缓存被重定向到工程内）。
"""


def build_readme() -> str:
    """把工程根 README 与运行说明合并成包内说明（保留原 README 全文）。"""
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    return RUN_MD + "\n\n---\n\n" + readme


def main() -> None:
    dest_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else DEST_DIR
    dest_dir.mkdir(parents=True, exist_ok=True)
    zip_path = ROOT / "report" / ZIP_NAME

    written = 0
    total = 0
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for name in INCLUDE_TOP:
            src = ROOT / name
            if not src.exists():
                continue
            if name in {"RUN.md", "README.md"}:
                continue  # 下面用合并后的说明写两份
            data = src.read_bytes()
            zf.writestr(f"VIEW/{name}", data)
            written += 1
            total += len(data)

        merged = build_readme().encode("utf-8")
        zf.writestr("VIEW/RUN.md", merged)
        zf.writestr("VIEW/README.md", merged)
        written += 2
        total += len(merged) * 2

        for d in INCLUDE_DIRS:
            base = ROOT / d
            if not base.exists():
                continue
            for path in sorted(base.rglob("*")):
                if path.is_dir():
                    continue
                rel_parts = path.relative_to(ROOT).parts
                if any(part in EXCLUDE_DIR_NAMES for part in rel_parts):
                    continue
                if path.suffix in {".tsbuildinfo", ".log"}:
                    continue
                if path.name.startswith("~$"):
                    continue
                data = path.read_bytes()
                zf.writestr(f"VIEW/{path.relative_to(ROOT).as_posix()}", data)
                written += 1
                total += len(data)

    size_mb = zip_path.stat().st_size / 1024 / 1024
    print(f"zip: {zip_path}  files={written}  raw={total/1024/1024:.1f} MB  zipped={size_mb:.1f} MB")

    target = dest_dir / ZIP_NAME
    target.write_bytes(zip_path.read_bytes())
    print(f"copied: {target}")


if __name__ == "__main__":
    main()
