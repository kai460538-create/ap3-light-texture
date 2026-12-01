#!/usr/bin/env python3
"""make_montage.py — 通用拼图工具（README / 实验报告用）

把若干张截图按列数拼成一张带中文标题与说明的对照图，风格与 light_components_2x2 一致。

用法示例：
  python tools/make_montage.py --out screenshots/e1_normal_compare.png --cols 3 \
      --tile 520x439 \
      --item docs/e1_close_off.png|① 关闭表面细节|只用几何法线，木纹只有颜色没有凹凸 \
      --item docs/e1_close_normal.png|② 法线贴图|切线空间法线 + TBN，木纹沟槽随光照起伏 \
      --item docs/e1_close_bump.png|③ 凹凸贴图|高度图差分求斜率，现算法线

参数：
  --out      输出 PNG（相对项目根或绝对路径）
  --cols     每行列数，默认 2
  --tile     单块图像尺寸 WxH，默认 620x388（原图按比例铺满该框）
  --item     一条对照项：图片路径|标题|说明，可重复
  --caption  可选，整张图的顶部大标题
"""

import argparse
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

GAP = 12
BG = (11, 15, 24)
FG = (230, 236, 247)
DIM = (140, 158, 186)
BORDER = (40, 54, 82)
CAP = 52


def load_font(size, bold=False):
    paths = ([r"C:\Windows\Fonts\msyhbd.ttc", r"C:\Windows\Fonts\msyh.ttc"] if bold
             else [r"C:\Windows\Fonts\msyh.ttc", r"C:\Windows\Fonts\simhei.ttf"])
    for path in paths:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def fit(img, box):
    """等比缩放并居中裁切到目标框（避免拉伸变形）。"""
    tw, th = box
    r = max(tw / img.width, th / img.height)
    img = img.resize((max(1, int(img.width * r)), max(1, int(img.height * r)), ), Image.LANCZOS)
    left = (img.width - tw) // 2
    top = (img.height - th) // 2
    return img.crop((left, top, left + tw, top + th))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--cols", type=int, default=2)
    ap.add_argument("--tile", default="620x388")
    ap.add_argument("--item", action="append", default=[], help="图片|标题|说明")
    ap.add_argument("--caption", default="")
    a = ap.parse_args()

    tw, th = (int(x) for x in a.tile.lower().split("x"))
    cols = max(1, a.cols)
    rows = (len(a.item) + cols - 1) // cols

    head = 46 if a.caption else 0
    W = GAP + cols * (tw + GAP)
    H = head + GAP + rows * (th + CAP + GAP)
    canvas = Image.new("RGB", (W, H), BG)
    draw = ImageDraw.Draw(canvas)

    f_title = load_font(17)
    f_sub = load_font(13)
    f_cap = load_font(20, bold=True)

    if a.caption:
        draw.text((GAP + 4, 12), a.caption, font=f_cap, fill=FG)

    for i, spec in enumerate(a.item):
        parts = spec.split("|")
        path = parts[0]
        title = parts[1] if len(parts) > 1 else os.path.basename(path)
        sub = parts[2] if len(parts) > 2 else ""
        full = path if os.path.isabs(path) else os.path.join(ROOT, path)

        img = Image.open(full).convert("RGB")
        img = fit(img, (tw, th))

        col, row = i % cols, i // cols
        x = GAP + col * (tw + GAP)
        y = head + GAP + row * (th + CAP + GAP)
        canvas.paste(img, (x, y + CAP))
        draw.rectangle([x, y + CAP, x + tw - 1, y + CAP + th - 1], outline=BORDER)
        draw.text((x + 4, y + 6), title, font=f_title, fill=FG)
        draw.text((x + 4, y + 28), sub, font=f_sub, fill=DIM)

    out = a.out if os.path.isabs(a.out) else os.path.join(ROOT, a.out)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    canvas.save(out)
    print(f"已写出 {os.path.relpath(out, ROOT)}  ({canvas.width}×{canvas.height})")


if __name__ == "__main__":
    main()
