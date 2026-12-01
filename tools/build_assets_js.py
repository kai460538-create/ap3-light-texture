#!/usr/bin/env python3
"""build_assets_js.py — 把 textures/ 与 env/ 里的图片内嵌成 base64，生成 js/assets/assets-data.js

为什么需要这一步：
  Chrome 在 file:// 下打开 index.html 时，<img> 里的图会被视为"跨源"，
  WebGL 的 texImage2D 直接抛 SecurityError（Failed to execute 'texImage2D': The image
  element contains cross-origin data）。这是浏览器同源策略对本地文件的限制，与代码无关。
  把图片转成 data: URL 内嵌进 JS 后，图片不再有跨源问题，双击 index.html 也能正常显示。

用法：
  python tools/build_assets_js.py            # 生成 / 更新
  python tools/serve.ps1                     # 或者干脆起个本地服务器，走原始文件路径

生成物不含任何敏感信息，只是纹理文件的 base64 副本；改了纹理记得重跑本脚本。
"""

from __future__ import annotations

import base64
import json
import os
import sys
from datetime import datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_DIRS = ["textures", "env"]
OUT_FILE = os.path.join(ROOT, "js", "assets", "assets-data.js")

MIME = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}


def collect() -> dict[str, str]:
    entries: dict[str, str] = {}
    for d in SRC_DIRS:
        folder = os.path.join(ROOT, d)
        if not os.path.isdir(folder):
            print(f"  ! 目录不存在，跳过：{d}")
            continue
        for name in sorted(os.listdir(folder)):
            path = os.path.join(folder, name)
            if not os.path.isfile(path):
                continue
            ext = os.path.splitext(name)[1].lower()
            mime = MIME.get(ext)
            if not mime:
                continue
            with open(path, "rb") as f:
                data = f.read()
            b64 = base64.b64encode(data).decode("ascii")
            key = f"{d}/{name}"
            entries[key] = f"data:{mime};base64,{b64}"
            print(f"  + {key:<28} {len(data)/1024:8.1f} KB")
    return entries


def main() -> int:
    if not os.path.isdir(os.path.join(ROOT, "textures")):
        print("请在项目根目录运行本脚本")
        return 1

    print("扫描资源：")
    entries = collect()
    if not entries:
        print("没有找到可内嵌的图片")
        return 1

    total_src = sum(len(v) for v in entries.values())
    os.makedirs(os.path.dirname(OUT_FILE), exist_ok=True)

    lines = [
        "// assets-data.js — 自动生成，请勿手改（由 tools/build_assets_js.py 生成）",
        "// 作用：把 textures/ 与 env/ 的图片以 data: URL 内嵌，",
        "// 让 file:// 直接双击打开时 WebGL 也能上传纹理（避开跨源限制）。",
        f"// 生成时间：{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}　文件数：{len(entries)}",
        "window.AP3_ASSETS = {",
    ]
    for i, (k, v) in enumerate(entries.items()):
        comma = "," if i < len(entries) - 1 else ""
        lines.append(f'  {json.dumps(k)}: "{v}"{comma}')
    lines.append("};")
    lines.append("window.AP3_ASSETS_META = " +
                 json.dumps({"count": len(entries),
                             "bytes": total_src,
                             "generated": datetime.now().strftime("%Y-%m-%d %H:%M:%S")},
                        ensure_ascii=False) + ";")
    lines.append("")

    with open(OUT_FILE, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lines))

    size = os.path.getsize(OUT_FILE)
    print(f"\n已写出 {os.path.relpath(OUT_FILE, ROOT)}：{len(entries)} 个资源，"
          f"{size/1024/1024:.2f} MB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
