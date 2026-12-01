#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
gen_assets.py — AP3 资源生成脚本（离线跑一次，产物入库）

生成内容：
  textures/floor_tiles.jpg    地面瓷砖（棋盘 + 勾缝 + 微噪声）
  textures/wall_plaster.jpg   墙面灰泥
  textures/wood.jpg           木纹（木箱漫反射）
  textures/wood_height.png    木纹高度图（E1 bump 对照）
  textures/wood_normal.png    切线空间法线贴图（由高度图 Sobel 求得，E1）
  textures/marble.jpg         展台石材
  textures/lampshade.jpg      灯罩织物
  env/{px,nx,py,ny,pz,nz}.png 立方体环境贴图 6 面（程序化"摄影棚"）
  docs/env_preview.png        6 面拼图（自检用）
  screenshots/uv_layout.png   UV 展开示意（README 用）
  screenshots/texture_dataflow.png  纹理数据流图（README 用）

用法：
  python tools/gen_assets.py                 # 全量生成
  python tools/gen_assets.py --only env      # 只生成某一类（textures/env/diagram）
所有纹理均为本脚本程序化生成，无第三方素材，无版权问题。
"""

import argparse
import math
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEX_DIR = os.path.join(ROOT, "textures")
ENV_DIR = os.path.join(ROOT, "env")
DOCS_DIR = os.path.join(ROOT, "docs")
SHOT_DIR = os.path.join(ROOT, "screenshots")

for d in (TEX_DIR, ENV_DIR, DOCS_DIR, SHOT_DIR):
    os.makedirs(d, exist_ok=True)


# ---------------------------------------------------------------------------
# 噪声工具：可平铺的值噪声 + fBm
# ---------------------------------------------------------------------------
def tileable_noise(w, h, cells, rng):
    """生成 [0,1] 的可平铺值噪声（网格首尾相接，再双三次放大）。"""
    g = rng.random((cells, cells)).astype(np.float32)
    g = np.vstack([g, g[:1, :]])
    g = np.hstack([g, g[:, :1]])
    img = Image.fromarray((g * 255).astype(np.uint8), "L").resize((w, h), Image.BICUBIC)
    return np.asarray(img, np.float32) / 255.0


def fbm(w, h, octaves=5, base=4, seed=0, persistence=0.5):
    """分形噪声叠加，值域归一到 [0,1]。"""
    rng = np.random.default_rng(seed)
    total = np.zeros((h, w), np.float32)
    amp, norm, cells = 1.0, 0.0, base
    for _ in range(octaves):
        total += amp * tileable_noise(w, h, cells, rng)
        norm += amp
        amp *= persistence
        cells = min(cells * 2, 512)
    return total / norm


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0 + 1e-9), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def to_img(rgb):
    return Image.fromarray(np.clip(rgb * 255.0, 0, 255).astype(np.uint8), "RGB")


def save(img, path, quality=92):
    if path.lower().endswith((".jpg", ".jpeg")):
        img.save(path, quality=quality, subsampling=1)
    else:
        img.save(path)
    print("  ->", os.path.relpath(path, ROOT), img.size)


# ---------------------------------------------------------------------------
# 1. 地面瓷砖
# ---------------------------------------------------------------------------
def make_floor(size=1024, tiles=4):
    rng = np.random.default_rng(11)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    tile = size // tiles
    ix = (xx // tile).astype(int)
    iy = (yy // tile).astype(int)
    checker = ((ix + iy) % 2).astype(np.float32)

    # 两种砖色：暖灰 / 冷灰
    c_dark = np.array([0.235, 0.232, 0.228], np.float32)
    c_light = np.array([0.395, 0.385, 0.372], np.float32)
    base = c_light[None, None, :] * checker[..., None] + c_dark[None, None, :] * (1 - checker[..., None])

    # 每块砖内部色差 + 细噪声（石头颗粒感）
    per_tile = rng.random((tiles, tiles)).astype(np.float32) * 0.06 - 0.03
    var = per_tile[iy % tiles, ix % tiles][..., None]
    grain = (fbm(size, size, octaves=6, base=64, seed=12) - 0.5)[..., None] * 0.055
    base = base + var + grain

    # 勾缝：距砖边 4px 内压暗，并向内做 1px 高光倒角
    local_x = (xx % tile)
    local_y = (yy % tile)
    edge = np.minimum(np.minimum(local_x, tile - 1 - local_x),
                      np.minimum(local_y, tile - 1 - local_y))
    grout = (edge < 4).astype(np.float32)
    bevel = np.exp(-((edge - 5.0) ** 2) / 6.0)
    base = base * (1 - 0.62 * grout[..., None]) + 0.10 * bevel[..., None] * (1 - checker[..., None])

    # 大面积污渍 / 反光不均，打破"贴图平铺感"
    dirt = smoothstep(0.45, 0.95, fbm(size, size, octaves=4, base=2, seed=13)) * 0.14
    base = base * (1 - dirt[..., None])

    img = to_img(base)
    img = img.filter(ImageFilter.GaussianBlur(0.6))  # 抗摩尔纹
    return img


# ---------------------------------------------------------------------------
# 2. 墙面灰泥
# ---------------------------------------------------------------------------
def make_plaster(size=1024):
    base = np.array([0.275, 0.278, 0.283], np.float32)[None, None, :]
    blotch = (fbm(size, size, octaves=5, base=3, seed=21) - 0.5)[..., None] * 0.10
    fine = (fbm(size, size, octaves=6, base=96, seed=22) - 0.5)[..., None] * 0.035
    # 上浅下深的竖向渐变（模拟天光从上方来）
    yy = np.mgrid[0:size, 0:size][0].astype(np.float32) / size
    grad = (0.16 * (0.5 - yy))[..., None]
    col = base + blotch + fine + grad
    # 轻微暖色偏移
    col = col * np.array([1.02, 1.0, 0.98], np.float32)
    return to_img(col)


# ---------------------------------------------------------------------------
# 3. 木纹（漫反射 + 高度 + 法线）
# ---------------------------------------------------------------------------
def stretched_noise(w, h, seed, cells_x, cells_y):
    """各向异性噪声：cells_x 少 → 横向平滑，cells_y 多 → 纵向细密（模拟木纤维）。
    网格首尾相接，保证贴图可平铺（否则会出现一条硬缝）。"""
    g = np.random.default_rng(seed).random((cells_y, cells_x)).astype(np.float32)
    g = np.vstack([g, g[:1, :]])
    g = np.hstack([g, g[:, :1]])
    img = Image.fromarray((g * 255).astype(np.uint8), "L").resize((w, h), Image.BICUBIC)
    return np.asarray(img, np.float32) / 255.0


def make_wood(size=1024):
    """木纹：年轮沿 v 方向（即贴图的竖直方向），纤维沿 u 拉长。
    全部周期量取整数频率，所以贴图左右/上下都能无缝平铺。"""
    w = h = size
    yy, xx = np.mgrid[0:w, 0:h].astype(np.float32)
    u = xx / w
    v = yy / h

    # 低频扭曲：让年轮不是笔直的线（取 3 个整数周期的低频噪声）
    warp = (fbm(w, h, octaves=4, base=2, seed=31) - 0.5) * 2.0
    warp2 = (fbm(w, h, octaves=3, base=3, seed=38) - 0.5) * 2.0

    # 木纤维：u 方向拉长的细纹（v 方向高频）
    fiber = stretched_noise(w, h, 33, cells_x=4, cells_y=128)
    fiber2 = stretched_noise(w, h, 35, cells_x=2, cells_y=48)
    fine = fbm(w, h, octaves=5, base=96, seed=32)

    # 年轮相位：整数频率（26）+ 小幅扭曲 → 环纹连续、不出现 swirl 打结
    phase = v * 26.0 + warp * 2.4 + warp2 * 0.9 + u * 2.0
    tone = 0.5 + 0.5 * np.sin(phase * 2.0 * np.pi)

    # 晚材线：宽度与深浅随低频噪声变化 → 有的年轮清晰、有的淡到看不见
    varN = fbm(w, h, octaves=3, base=2, seed=36)
    width = 0.020 + 0.030 * varN
    depth = 0.04 + 0.20 * smoothstep(0.2, 0.9, varN)
    frac = np.mod(phase, 1.0)
    latewood = np.exp(-((frac - 0.55) ** 2) / (2 * width ** 2)) * depth

    # 高度：以纤维为主，年轮线略微凹下（真实木头上晚材比早材硬而略低）
    hmap = 0.44 * fiber + 0.26 * fiber2 + 0.18 * fine + 0.12 * tone
    hmap = np.clip(hmap - 0.16 * latewood, 0, 1)

    # 颜色：降低饱和度，避免"橙色塑料"
    c_light = np.array([0.520, 0.392, 0.262], np.float32)
    c_dark = np.array([0.268, 0.186, 0.118], np.float32)
    col = c_dark[None, None, :] + (c_light - c_dark)[None, None, :] * hmap[..., None]
    hueVar = (fbm(w, h, octaves=3, base=2, seed=37) - 0.5) * 0.10
    col = col * (1 + hueVar[..., None]) * (1 - 0.22 * latewood[..., None])

    diffuse = to_img(col)
    height = Image.fromarray((hmap * 255).astype(np.uint8), "L")
    return diffuse, height


def height_to_normal(height_img, target_slope=0.30):
    """高度图 -> 切线空间法线贴图（R=+U, G=+V, B=+N）。

    斜率按 95 分位自适应归一：无论纹理对比度多高，都不会出现"法线爆表"
    （法线过强时片元着色器里的凹凸会变成噪点）。
    """
    hm = np.asarray(height_img.filter(ImageFilter.GaussianBlur(1.2)), np.float32) / 255.0
    dx = np.gradient(hm, axis=1)
    dy = np.gradient(hm, axis=0)
    # 像素间距归一，使斜率与分辨率无关
    gx = -dx * hm.shape[1]
    gy = -dy * hm.shape[0]
    mag = np.sqrt(gx * gx + gy * gy)
    p95 = np.percentile(mag, 95)
    scale = target_slope / max(p95, 1e-9)
    nx, ny = gx * scale, gy * scale
    nz = np.ones_like(nx)
    length = np.sqrt(nx * nx + ny * ny + nz * nz)
    nx, ny, nz = nx / length, ny / length, nz / length
    rgb = np.stack([nx * 0.5 + 0.5, ny * 0.5 + 0.5, nz * 0.5 + 0.5], axis=-1)
    return to_img(rgb)


# ---------------------------------------------------------------------------
# 4. 石材（展台）
# ---------------------------------------------------------------------------
def make_marble(size=1024):
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    # 低频湍流：只用来缓慢扭曲纹路走向，不要高频噪声
    turbA = (fbm(size, size, octaves=3, base=2, seed=41) - 0.5)
    turbB = (fbm(size, size, octaves=2, base=2, seed=42) - 0.5)

    # 主脉：沿一条斜向流动的窄带（相位过零点处成线）
    field = xx * 0.0048 + yy * 0.0019 + turbA * 3.4 + 0.45 * np.sin(yy * 0.011 + turbB * 5.0)
    primary = 1.0 - smoothstep(0.015, 0.075, np.abs((field % 1.0) - 0.5))

    # 次脉：另一走向、更细更淡；再加一片云雾状底色
    field2 = xx * -0.0021 + yy * 0.0035 + turbB * 2.6
    secondary = 1.0 - smoothstep(0.0, 0.045, np.abs((field2 % 1.0) - 0.5) * 1.6)
    cloud = smoothstep(0.35, 0.85, fbm(size, size, octaves=4, base=3, seed=44))

    base_col = np.array([0.088, 0.090, 0.100], np.float32)
    vein_col = np.array([0.70, 0.715, 0.735], np.float32)
    cloud_col = np.array([0.20, 0.205, 0.215], np.float32)

    col = base_col[None, None, :] + (cloud_col - base_col)[None, None, :] * (cloud[..., None] * 0.55)
    col = col + (vein_col - col) * (primary[..., None] * 0.85)
    col = col + (vein_col * 0.7 - col) * (secondary[..., None] * 0.30)

    speck = (fbm(size, size, octaves=6, base=128, seed=43) - 0.5)[..., None] * 0.035
    col = np.clip(col + speck, 0, 1)
    return to_img(col)


# ---------------------------------------------------------------------------
# 5. 灯罩织物
# ---------------------------------------------------------------------------
def make_fabric(size=512):
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    weave_x = 0.5 + 0.5 * np.sin(xx * math.pi / 2.0)
    weave_y = 0.5 + 0.5 * np.sin(yy * math.pi / 2.0)
    weave = (weave_x * weave_y) * 0.08
    noise = (fbm(size, size, octaves=4, base=96, seed=51) - 0.5) * 0.05
    base = np.array([0.82, 0.76, 0.64], np.float32)[None, None, :]
    col = base + (weave + noise)[..., None]
    return to_img(col)


# ---------------------------------------------------------------------------
# 6. 立方体环境贴图（程序化"摄影棚 / 展厅"）
# ---------------------------------------------------------------------------
def env_color(d):
    """d: (...,3) 单位方向 -> 线性 RGB（0..1，可 >1 表示亮斑）。

    这张立方图同时承担两个职责：
      1) 环境反射：必须有几个明确的高亮形状（太阳、天光板），否则金属表面反射一片糊；
      2) 天空背景：展厅是敞顶的，抬头要能看到黄昏天空，而不是一块灰。
    所以上半球画"黄昏天空 + 太阳 + 云"，下半球画"展厅地面 + 暖色灯带"。
    """
    x, y, z = d[..., 0], d[..., 1], d[..., 2]

    # --- 天空：天顶深蓝 → 地平线暖橘（黄昏），用 0.55 次幂让暖色只压在地平线附近 ---
    up = np.clip(y, 0.0, 1.0)
    k = up ** 0.55
    zenith = np.array([0.135, 0.215, 0.400], np.float32)
    horizon = np.array([0.780, 0.560, 0.380], np.float32)
    sky = zenith[None, :] * k[..., None] + horizon[None, :] * (1.0 - k[..., None])
    sky_mask = smoothstep(-0.06, 0.10, y)        # y<0 换成地面

    # --- 太阳：地平线上方一点的暖白光球（反射里最亮的那块就是它） ---
    sun_dir = np.array([0.30, 0.16, -0.94], np.float32)
    sun_dir = sun_dir / np.linalg.norm(sun_dir)
    cosang = d[..., 0] * sun_dir[0] + d[..., 1] * sun_dir[1] + d[..., 2] * sun_dir[2]
    disc = smoothstep(0.9885, 0.9975, cosang)                 # 很小的实心圆
    glow = np.clip(cosang, 0.0, 1.0) ** 220                    # 周围一圈柔光
    sun = disc[..., None] * np.array([1.95, 1.62, 1.12], np.float32)[None, :] \
        + (glow * 0.38)[..., None] * np.array([1.00, 0.72, 0.42], np.float32)[None, :]

    # --- 云：低频条纹（用正弦叠加近似，避免逐像素噪声太碎） ---
    band = 0.5 + 0.5 * np.sin(x * 5.2 + z * 2.1 + 1.2)
    band2 = 0.5 + 0.5 * np.sin(z * 7.4 - x * 3.3 + 2.6)
    cloud = (band * 0.55 + band2 * 0.45) ** 2.2
    cloud_amt = cloud * smoothstep(0.18, 0.55, y) * 0.55
    cloud_col = np.array([0.92, 0.86, 0.82], np.float32)
    sky = sky + cloud_amt[..., None] * cloud_col[None, :]

    # --- 地面（y < -0.02）：偏暖的深灰，带一点起伏（展厅地砖的粗糙反射） ---
    floor_mask = smoothstep(-0.02, -0.16, y)
    floor_col = np.array([0.145, 0.135, 0.128], np.float32)
    ripple = 0.030 * np.sin(x * 9.0) * np.sin(z * 9.0)
    floor = floor_col[None, :] + ripple[..., None]

    col = sky * sky_mask[..., None] + floor * (1 - sky_mask[..., None])
    col = col + sun * sky_mask[..., None]

    # --- 顶部柔光箱：只在方向空间上做一个宽的高斯型亮斑 ---
    # 关键是"方向连续"：用夹角余弦而不是立方图上的矩形，亮斑跨面时不会被面边界
    # 切成硬边梯形，反射到镜面球上就是一块由中心向四周衰减的柔和亮块。
    box_dir = np.array([0.10, 1.00, -0.06], np.float32)
    box_dir = box_dir / np.linalg.norm(box_dir)
    cos_box = d[..., 0] * box_dir[0] + d[..., 1] * box_dir[1] + d[..., 2] * box_dir[2]
    softbox = np.clip(cos_box, 0.0, 1.0) ** 5.0
    # 方形感：沿 x / z 两个角向再收一点，但仍是平滑衰减（不是矩形裁切）
    ang_x = np.abs(np.arctan2(x, np.maximum(y, 1e-3)))
    ang_z = np.abs(np.arctan2(z, np.maximum(y, 1e-3)))
    box_shape = np.exp(-(ang_x ** 2) / (0.34 ** 2)) * np.exp(-(ang_z ** 2) / (0.42 ** 2))
    col = col + (softbox * box_shape)[..., None] * np.array([1.00, 0.99, 0.95], np.float32)[None, :] * 0.85

    # --- 侧面暖色灯带：同样做成方向上的宽亮斑，边缘全柔和 ---
    strip_dir = np.array([1.00, 0.16, -0.22], np.float32)
    strip_dir = strip_dir / np.linalg.norm(strip_dir)
    cos_strip = d[..., 0] * strip_dir[0] + d[..., 1] * strip_dir[1] + d[..., 2] * strip_dir[2]
    strip = np.clip(cos_strip, 0.0, 1.0) ** 12.0
    col = col + strip[..., None] * np.array([1.16, 0.84, 0.56], np.float32)[None, :] * 0.40

    # --- 远处地平线压暗一点，避免反射时整条"腰带"过曝 ---
    haze = smoothstep(0.20, 0.02, np.abs(y)) * 0.14
    col = col * (1 - haze[..., None])

    return col



def env_face(name, size=512):
    """按 OpenGL 立方体贴图面容映射生成 6 面（u 左→右，v 上→下）。"""
    u = ((np.arange(size) + 0.5) / size) * 2 - 1
    v = ((np.arange(size) + 0.5) / size) * 2 - 1
    U, V = np.meshgrid(u, v)  # U 横向, V 纵向(上→下)

    if name == "px":   # +X
        d = np.stack([np.ones_like(U), -V, -U], -1)
    elif name == "nx":  # -X
        d = np.stack([-np.ones_like(U), -V, U], -1)
    elif name == "py":  # +Y
        d = np.stack([U, np.ones_like(U), V], -1)
    elif name == "ny":  # -Y
        d = np.stack([U, -np.ones_like(U), -V], -1)
    elif name == "pz":  # +Z
        d = np.stack([U, -V, np.ones_like(U)], -1)
    elif name == "nz":  # -Z
        d = np.stack([-U, -V, -np.ones_like(U)], -1)
    else:
        raise ValueError(name)

    d = d / np.linalg.norm(d, axis=-1, keepdims=True)
    return to_img(env_color(d))


# ---------------------------------------------------------------------------
# 7. 说明图：UV 展开 + 数据流
# ---------------------------------------------------------------------------
def _font(size, bold=False):
    for p in (r"C:\Windows\Fonts\msyhbd.ttc" if bold else r"C:\Windows\Fonts\msyh.ttc",
              r"C:\Windows\Fonts\msyhbd.ttc", r"C:\Windows\Fonts\msyh.ttc",
              r"C:\Windows\Fonts\simhei.ttf", r"C:\Windows\Fonts\arial.ttf"):
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                continue
    return ImageFont.load_default()


def _arrow(draw, x1, y1, x2, y2, color, width=3, head=12):
    draw.line((x1, y1, x2, y2), fill=color, width=width)
    ang = math.atan2(y2 - y1, x2 - x1)
    for s in (+1, -1):
        a = ang + s * math.radians(26)
        draw.line((x2, y2, x2 - head * math.cos(a), y2 - head * math.sin(a)), fill=color, width=width)


def _chip(draw, xy, text, font, fg=(255, 224, 170), bg=(12, 16, 24)):
    """带底色的文字标签，避免压在网格线上看不清。"""
    x, y = xy
    w = draw.textlength(text, font=font)
    h = font.size + 6
    draw.rectangle((x - 3, y - 2, x + w + 3, y + h + 1), fill=bg)
    draw.text((x, y), text, font=font, fill=fg)


def make_uv_layout():
    """立方体 UV 展开示意：左侧展开网（标 UV 范围），右侧纹理与 UV 网格对照。"""
    W, H = 1400, 860
    img = Image.new("RGB", (W, H), (14, 17, 24))
    dr = ImageDraw.Draw(img)
    f_title = _font(34, True)
    f_lab = _font(20)
    f_small = _font(17)
    f_mono = _font(15)

    dr.text((40, 26), "立方体 UV 展开示意（每个面各占 [0,1]² 的完整纹理）", font=f_title, fill=(214, 226, 245))
    dr.text((40, 74), "地面/墙面的平面同理；球的 UV 为经度 u、纬度 v 的球面参数化", font=f_small, fill=(140, 158, 185))

    # ---------- 左：立方体展开网 ----------
    ox, oy, fs = 110, 150, 150
    faces = {
        "上 (+Y)": (ox + fs, oy),
        "左 (-X)": (ox, oy + fs),
        "前 (+Z)": (ox + fs, oy + fs),
        "右 (+X)": (ox + 2 * fs, oy + fs),
        "后 (-Z)": (ox + 3 * fs, oy + fs),
        "下 (-Y)": (ox + fs, oy + 2 * fs),
    }
    for name, (fx, fy) in faces.items():
        dr.rectangle((fx, fy, fx + fs, fy + fs), fill=(30, 42, 62), outline=(96, 140, 205), width=2)
        for i in range(1, 4):
            dr.line((fx + fs * i / 4, fy, fx + fs * i / 4, fy + fs), fill=(58, 78, 108), width=1)
            dr.line((fx, fy + fs * i / 4, fx + fs, fy + fs * i / 4), fill=(58, 78, 108), width=1)
        tw = dr.textlength(name, font=f_lab)
        dr.text((fx + (fs - tw) / 2, fy + 12), name, font=f_lab, fill=(226, 232, 245))

    # 只在"前"面标 UV 轴（角点标注留给右图）
    fx, fy = faces["前 (+Z)"]
    ax, ay = fx + 20, fy + fs - 20
    dr.line((ax, ay, ax + 46, ay), fill=(255, 196, 92), width=3)
    dr.text((ax + 52, ay - 11), "u →", font=f_lab, fill=(255, 196, 92))
    dr.line((ax, ay, ax, ay - 46), fill=(255, 196, 92), width=3)
    dr.text((ax + 9, ay - 72), "v ↑", font=f_lab, fill=(255, 196, 92))
    dr.ellipse((ax - 4, ay - 4, ax + 4, ay + 4), fill=(255, 196, 92))
    _chip(dr, (ax + 10, ay - 26), "(0,0)", f_mono)

    dr.text((ox - 4, oy + 3 * fs + 22), "每个面独立映射到整张纹理：顶点 aUV ∈ {0,1}²", font=f_small, fill=(150, 168, 195))
    dr.text((ox - 4, oy + 3 * fs + 50), "盒体 24 个顶点（6 面 × 4），面间不共享 UV → 接缝处不串色", font=f_small, fill=(150, 168, 195))

    # ---------- 右：纹理 + UV 网格 ----------
    tx, ty, tsz = 900, 200, 470
    tex = Image.open(os.path.join(TEX_DIR, "wood.jpg")).convert("RGB").resize((tsz, tsz), Image.LANCZOS)
    img.paste(tex, (tx, ty))
    dr = ImageDraw.Draw(img)
    for i in range(1, 4):
        dr.line((tx + tsz * i / 4, ty, tx + tsz * i / 4, ty + tsz), fill=(245, 245, 245), width=1)
        dr.line((tx, ty + tsz * i / 4, tx + tsz, ty + tsz * i / 4), fill=(245, 245, 245), width=1)
    dr.rectangle((tx, ty, tx + tsz, ty + tsz), outline=(120, 160, 225), width=2)

    dr.text((tx, ty - 44), "wood.jpg（漫反射位图，1024²）", font=f_lab, fill=(214, 226, 245))
    for (cx, cy), lab, anchor in [
        ((tx, ty + tsz), "(0,0) 左下", "bl"), ((tx + tsz, ty + tsz), "(1,0) 右下", "br"),
        ((tx, ty), "(0,1) 左上", "tl"), ((tx + tsz, ty), "(1,1) 右上", "tr")]:
        dr.ellipse((cx - 5, cy - 5, cx + 5, cy + 5), fill=(255, 196, 92))
        tw = dr.textlength(lab, font=f_mono)
        if anchor == "bl":
            _chip(dr, (cx + 8, cy - 26), lab, f_mono)
        elif anchor == "br":
            _chip(dr, (cx - tw - 8, cy - 26), lab, f_mono)
        elif anchor == "tl":
            _chip(dr, (cx + 8, cy + 8), lab, f_mono)
        else:
            _chip(dr, (cx - tw - 8, cy + 8), lab, f_mono)

    dr.text((tx - 4, ty + tsz + 36), "上传时 UNPACK_FLIP_Y_WEBGL = true：图片顶部对应 v = 1", font=f_small, fill=(150, 168, 195))
    dr.text((tx - 4, ty + tsz + 64), "→ 顶点 v 增大方向与图片视觉上方一致，避免纹理上下颠倒", font=f_small, fill=(150, 168, 195))

    # 展开网 → 纹理 的连接箭头
    x1, y1, x2, y2 = ox + 4 * fs + 40, oy + fs + fs // 2, tx - 26, ty + tsz // 2
    _arrow(dr, x1, y1, x2, y2, (110, 150, 210), width=3, head=14)
    tt = "UV 映射"
    dr.text(((x1 + x2) / 2 - 34, y1 - 34), tt, font=f_lab, fill=(140, 170, 215))

    save(img, os.path.join(SHOT_DIR, "uv_layout.png"))


def make_dataflow():
    """纹理数据流图：顶点 UV → 光栅插值 → 纹理采样 → 片元颜色。"""
    W, H = 1400, 640
    img = Image.new("RGB", (W, H), (14, 17, 24))
    dr = ImageDraw.Draw(img)
    f_title = _font(32, True)
    f_lab = _font(21)
    f_small = _font(17)
    f_mono = _font(16)

    dr.text((40, 26), "纹理映射数据流：顶点 UV → 纹理采样 → 片元颜色", font=f_title, fill=(214, 226, 245))

    boxes = [
        ("JS 顶点数组\npositions + uvs", (60, 190), (300, 300), (34, 46, 66), (110, 150, 210)),
        ("VBO / VAO\nattribute aUV (vec2)", (360, 190), (600, 300), (34, 46, 66), (110, 150, 210)),
        ("顶点着色器\nout vec2 vUV = aUV", (660, 190), (900, 300), (40, 56, 52), (120, 195, 145)),
        ("光栅化\n三角形内线性插值", (960, 190), (1200, 300), (34, 46, 66), (110, 150, 210)),
        ("片元着色器\ntexture(uTex, vUV)", (960, 380), (1200, 490), (56, 44, 62), (190, 150, 230)),
        ("逐片元颜色\nfragColor = tex * 光照系数", (660, 380), (900, 490), (60, 50, 32), (235, 190, 100)),
    ]
    for (title, (x0, y0), (x1, y1), fill, edge) in boxes:
        dr.rounded_rectangle((x0, y0, x1, y1), radius=12, fill=fill, outline=edge, width=2)
        lines = title.split("\n")
        total = len(lines) * 28
        for i, ln in enumerate(lines):
            tw = dr.textlength(ln, font=f_lab if i == 0 else f_mono)
            dr.text((x0 + (x1 - x0 - tw) / 2, y0 + (y1 - y0 - total) / 2 + i * 28),
                    ln, font=f_lab if i == 0 else f_mono, fill=(228, 236, 248))

    _arrow(dr, 306, 245, 354, 245, (130, 165, 220))
    _arrow(dr, 606, 245, 654, 245, (130, 165, 220))
    _arrow(dr, 906, 245, 954, 245, (130, 165, 220))
    # 光栅 → 片元（向下）
    dr.line((1080, 306, 1080, 372), fill=(130, 165, 220), width=3)
    _arrow(dr, 1080, 306, 1080, 376, (130, 165, 220))
    _arrow(dr, 954, 435, 906, 435, (130, 165, 220))
    dr.text((1092, 318), "每个片元拿到自己的 (u,v)", font=f_small, fill=(150, 168, 195))

    # 右下角示意：一张小纹理 + 采样点
    tx, ty, sz = 1240, 400, 120
    dr.rectangle((tx, ty, tx + sz, ty + sz), fill=(38, 34, 28), outline=(150, 120, 90), width=2)
    for i in range(1, 4):
        dr.line((tx + sz * i / 4, ty, tx + sz * i / 4, ty + sz), fill=(80, 66, 52), width=1)
    dr.ellipse((tx + 26 - 5, ty + 78 - 5, tx + 26 + 5, ty + 78 + 5), fill=(255, 200, 110))
    dr.text((tx - 6, ty + sz + 8), "采样 (u,v) 处的纹素", font=f_mono, fill=(255, 220, 160))

    # 底部备注
    notes = [
        "① aUV 是普通顶点属性，随三角形在屏幕空间线性插值 —— 这正是“UV 随形变自动贴合”的原因；",
        "② 纹理坐标是归一化的 [0,1]，与分辨率无关；uvScale 通过放大/缩小 UV 实现平铺；",
        "③ 采样结果只是“材质基色”，还要乘以 Phong 的光照系数（环境 + 漫反射 + 镜面）才成为最终片元颜色。",
    ]
    for i, t in enumerate(notes):
        dr.text((64, 540 + i * 30), t, font=f_small, fill=(158, 176, 200))

    out = os.path.join(SHOT_DIR, "texture_dataflow.png")
    save(img, out)


# ---------------------------------------------------------------------------
# main
# ---------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", choices=["textures", "env", "diagram"], default=None)
    args = ap.parse_args()

    if args.only in (None, "textures"):
        print("[textures]")
        save(make_floor(), os.path.join(TEX_DIR, "floor_tiles.jpg"))
        save(make_plaster(), os.path.join(TEX_DIR, "wall_plaster.jpg"))
        wood, hmap = make_wood()
        save(wood, os.path.join(TEX_DIR, "wood.jpg"))
        hmap.save(os.path.join(TEX_DIR, "wood_height.png"))
        print("  ->", os.path.relpath(os.path.join(TEX_DIR, "wood_height.png"), ROOT))
        save(height_to_normal(hmap), os.path.join(TEX_DIR, "wood_normal.png"))
        save(make_marble(), os.path.join(TEX_DIR, "marble.jpg"))
        save(make_fabric(), os.path.join(TEX_DIR, "lampshade.jpg"))

    if args.only in (None, "env"):
        print("[env]")
        faces = {}
        for name in ("px", "nx", "py", "ny", "pz", "nz"):
            f = env_face(name, 512)
            faces[name] = f
            save(f, os.path.join(ENV_DIR, name + ".png"))
        # 自检拼图：上排 +Y / -Z / +Z，下排 -Y / +X / -X
        sheet = Image.new("RGB", (512 * 3, 512 * 2), (0, 0, 0))
        for i, name in enumerate(("py", "pz", "nz", "ny", "px", "nx")):
            sheet.paste(faces[name], ((i % 3) * 512, (i // 3) * 512))
        save(sheet, os.path.join(DOCS_DIR, "env_preview.png"))

    if args.only in (None, "diagram"):
        print("[diagram]")
        make_uv_layout()
        make_dataflow()

    print("done.")


if __name__ == "__main__":
    main()
