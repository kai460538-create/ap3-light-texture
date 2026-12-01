#!/usr/bin/env python3
"""make_light_montage.py — 把四张三分量对照截图拼成 2×2 图（README 用）

输入：screenshots/light_full.png / light_ambient.png / light_diffuse.png / light_specular.png
输出：screenshots/light_components_2x2.png
"""

import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOT = os.path.join(ROOT, "screenshots")
OUT = os.path.join(SHOT, "light_components_2x2.png")

ITEMS = [
    ("light_full.png", "① 三分量全开（正常 Phong）", "环境 + 漫反射 + 镜面：完整的光照层次与高光"),
    ("light_ambient.png", "② 只开环境光", "平光：物体有颜色但无明暗变化，没有体积感"),
    ("light_diffuse.png", "③ 只开漫反射", "哑光：明暗随法线与光向变化，金属也失去高光"),
    ("light_specular.png", "④ 只开镜面反射", "只有与视线对称处非零：画面近黑，仅剩高光斑"),
]

TW, TH = 620, 388          # 单块图像尺寸（原图 1280×800 等比缩小）
CAP = 52                   # 每块标题栏高度
GAP = 12
BG = (11, 15, 24)
FG = (230, 236, 247)
DIM = (140, 158, 186)


def load_font(size):
    for path in (r"C:\Windows\Fonts\msyh.ttc", r"C:\Windows\Fonts\msyhbd.ttc",
                 r"C:\Windows\Fonts\simhei.ttf"):
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def main():
    f_title = load_font(17)
    f_sub = load_font(13)

    W = GAP + 2 * (TW + GAP)
    H = GAP + 2 * (TH + CAP + GAP)
    canvas = Image.new("RGB", (W, H), BG)
    draw = ImageDraw.Draw(canvas)

    for i, (name, title, sub) in enumerate(ITEMS):
        img = Image.open(os.path.join(SHOT, name)).convert("RGB")
        img = img.resize((TW, TH), Image.LANCZOS)
        col = i % 2
        row = i // 2
        x = GAP + col * (TW + GAP)
        y = GAP + row * (TH + CAP + GAP)
        canvas.paste(img, (x, y + CAP))
        draw.rectangle([x, y + CAP, x + TW - 1, y + CAP + TH - 1], outline=(40, 54, 82))
        draw.text((x + 4, y + 6), title, font=f_title, fill=FG)
        draw.text((x + 4, y + 28), sub, font=f_sub, fill=DIM)

    canvas.save(OUT)
    print(f"已写出 {os.path.relpath(OUT, ROOT)}  ({canvas.width}×{canvas.height})")


if __name__ == "__main__":
    main()
