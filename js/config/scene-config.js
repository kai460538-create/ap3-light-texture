// scene-config.js — 场景的声明式配置（全部内容都在这里，渲染器不认识具体物体）
// 新增一个物体 = 在 objects 里加一条；新增一种材质 = materials 里加一条。
//
// 坐标约定：Y 向上，地面在 y = 0，房间中心在原点，房间 12×12、高 5。
// 尺寸按"米"设计（展台 0.9 高、展品 0.5~1.2），相机默认距离 12 左右。
//
// 场景构成（12 个物体）：
//   地面 ×1、墙 ×3、展台 ×2、展品（镜面球 / 金环 / 木箱 / 玻璃球）×4、台灯（灯杆 + 灯罩）×2
// 光源：方向光（窗光）+ 点光（台灯），环境光用半球模型（天光 + 地面反弹）。

"use strict";
window.AP3 = window.AP3 || {};

AP3.Config.scene = (function () {

    // ---------------------------------------------------------------- 相机
    const camera = {
        azimuth: 26,
        elevation: 19,
        distance: 9.2,
        target: [0, 1.2, 0.15],
        fov: 45,
        near: 0.1,
        far: 80
    };

    // ---------------------------------------------------------------- 环境光（半球）
    // sky/ground 是"上方天光 / 下方地面反弹"的辐照度，intensity 统一缩放。
    // 半球模型的意义：球体顶部偏冷、底部偏暖，单个常数环境光做不出这种体积差。
    const ambient = {
        sky: [0.52, 0.58, 0.70],
        ground: [0.22, 0.19, 0.16],
        intensity: 1.6
    };

    // ---------------------------------------------------------------- 材质
    // 字段含义见 js/scene/material.js 的 DEFAULTS；这里只写关心的项。
    // ka/kd/ks 是 Phong 三个系数，shininess 是高光指数，reflectivity 留给环境贴图（P5）。
    const materials = {
        floor: {
            name: "地面 · 瓷砖",
            ka: [0.22, 0.22, 0.24],
            kd: [0.95, 0.95, 0.97],
            ks: [0.42, 0.42, 0.43],
            shininess: 20,
            diffuseTex: "floor",
            uvScale: [3, 3],
            roughness: 0.35,
            reflectivity: 0.06,
            envIntensity: 0.5
        },
        plaster: {
            name: "墙面 · 灰泥",
            ka: [0.30, 0.30, 0.32],
            kd: [0.90, 0.90, 0.92],
            ks: [0.05, 0.05, 0.05],
            shininess: 12,
            diffuseTex: "wall",
            uvScale: [2, 1.2]
        },
        marble: {
            name: "展台 · 大理石",
            ka: [0.20, 0.20, 0.22],
            kd: [0.94, 0.94, 0.96],
            ks: [0.70, 0.70, 0.72],
            shininess: 32,
            diffuseTex: "marble",
            uvScale: [1.6, 1],
            roughness: 0.18,
            reflectivity: 0.12
        },
        gold: {
            name: "金环 · 抛光金属",
            ka: [0.28, 0.23, 0.12],
            kd: [0.86, 0.70, 0.34],
            ks: [1.00, 0.94, 0.72],
            shininess: 48,
            roughness: 0.12,
            reflectivity: 0.45
        },
        chrome: {
            name: "镜面球 · 镀铬",
            ka: [0.26, 0.28, 0.31],
            kd: [0.58, 0.60, 0.64],
            ks: [1.0, 1.0, 1.0],
            shininess: 96,
            roughness: 0.05,
            reflectivity: 1.0
        },
        wood: {
            name: "木箱 · 法线/凹凸贴图",
            ka: [0.16, 0.13, 0.11],
            kd: [0.66, 0.52, 0.38],
            ks: [0.30, 0.28, 0.26],
            shininess: 20,
            diffuseTex: "wood",
            normalTex: "woodNormal",     // E1：切线空间法线贴图
            bumpTex: "woodHeight",       // E1：高度图（凹凸贴图模式用）
            normalStrength: 1.15,
            uvScale: [1.4, 1.4]
        },
        glass: {
            name: "玻璃球 · 半透明",
            ka: [0.26, 0.32, 0.38],
            kd: [0.44, 0.52, 0.58],
            ks: [1.0, 1.0, 1.0],
            shininess: 72,
            opacity: 0.30,
            doubleSided: true,     // 透明体两面都要画，否则背面看不到
            reflectivity: 0.6,
            roughness: 0.08
        },
        lampMetal: {
            name: "台灯 · 金属杆",
            ka: [0.14, 0.14, 0.15],
            kd: [0.30, 0.31, 0.33],
            ks: [0.90, 0.90, 0.92],
            shininess: 80,
            roughness: 0.15,
            reflectivity: 0.25
        },
        lampShade: {
            name: "台灯 · 织物灯罩",
            ka: [0.24, 0.18, 0.12],
            kd: [0.84, 0.76, 0.62],
            ks: [0.06, 0.06, 0.06],
            shininess: 16,
            diffuseTex: "lampshade",
            emissive: [0.24, 0.15, 0.058],  // 布罩透出的自发光：低一点，让罩体本身有受光渐变而不是一块橙色
            doubleSided: true
        },
        bulb: {
            name: "台灯 · 灯泡",
            ka: [0.0, 0.0, 0.0],
            kd: [0.02, 0.02, 0.02],
            ks: [0.0, 0.0, 0.0],
            shininess: 8,
            emissive: [1.70, 1.34, 0.88]    // 自发光直接当光源外观，>1 的部分被曝光截断成亮白
        },
        // 后墙上的发光窗：方向光的可见来源，只做外观不参与投影
        windowGlow: {
            name: "窗户 · 发光玻璃",
            ka: [0.0, 0.0, 0.0],
            kd: [0.05, 0.06, 0.08],
            ks: [0.1, 0.1, 0.1],
            shininess: 32,
            emissive: [1.30, 1.38, 1.55]    // 偏冷的天空色，和暖黄的台灯形成对比
        },
        windowFrame: {
            name: "窗户 · 深色窗框",
            ka: [0.10, 0.08, 0.06],
            kd: [0.24, 0.17, 0.11],
            ks: [0.12, 0.10, 0.08],
            shininess: 20
        }
    };

    // ---------------------------------------------------------------- 光源
    // 方向光：dir 是"光的传播方向"（从右后上方的窗射入室内）
    // 点光：pos + range（range 外平滑衰减到 0）
    const lights = [
        {
            id: "sun",
            type: "directional",
            name: "窗光（方向光）",
            dir: [0.34, -0.84, 0.42],
            color: [1.00, 0.97, 0.90],
            intensity: 1.15,
            castShadow: true         // P6：投影到阴影贴图
        },
        {
            id: "lamp",
            type: "point",
            name: "台灯（点光）",
            pos: [-3.4, 1.86, 2.8],
            color: [1.00, 0.74, 0.46],
            intensity: 1.6,
            range: 7.0,
            castShadow: true         // P8：点光立方体阴影（6 面各渲染一次）
        }
    ];

    // ---------------------------------------------------------------- 物体
    // pos = 物体中心位置；rot = [x, y, z]，角度制；cycle 顺序即绘制顺序（不透明部分）
    const objects = [
        // ---- 地面与墙（房间 12 × 12、高 5）----
        {
            id: "floor", name: "地面（接阴影）",
            geometry: "plane", params: { width: 12, depth: 12, segX: 1, segZ: 1 },
            material: "floor", pos: [0, 0, 0],
            pickable: true, castShadow: true, receiveShadow: true    // 地面也写入阴影图：既挡住更低的物体，深度图里才看得出场景轮廓
        },
        {
            id: "wall_back", name: "后墙（-Z）",
            geometry: "plane", params: { width: 12, depth: 6 },
            material: "plaster", pos: [0, 3, -6], rot: [90, 0, 0],
            pickable: true, castShadow: false, receiveShadow: true
        },
        {
            id: "wall_left", name: "左墙（-X）",
            geometry: "plane", params: { width: 12, depth: 6 },
            material: "plaster", pos: [-6, 3, 0], rot: [90, 90, 0],
            pickable: true, castShadow: false, receiveShadow: true
        },
        {
            id: "wall_right", name: "右墙（+X）",
            geometry: "plane", params: { width: 12, depth: 6 },
            material: "plaster", pos: [6, 3, 0], rot: [90, -90, 0],
            pickable: true, castShadow: false, receiveShadow: true
        },


        // ---- 展台 A：镜面球 ----
        {
            id: "pedestal_a", name: "展台 A（圆柱）",
            geometry: "cylinder", params: { radius: 0.5, height: 0.9, seg: 64 },
            material: "marble", pos: [-2.4, 0.45, -1.4],
            pickable: true, castShadow: true, receiveShadow: true
        },
        {
            id: "mirror_ball", name: "镜面球（环境贴图）",
            geometry: "sphere", params: { radius: 0.6, segU: 64, segV: 32 },
            material: "chrome", pos: [-2.4, 1.5, -1.4],
            pickable: true, castShadow: true, receiveShadow: true
        },

        // ---- 展台 B：金环 ----
        {
            id: "pedestal_b", name: "展台 B（圆柱）",
            geometry: "cylinder", params: { radius: 0.55, height: 0.7, seg: 64 },
            material: "marble", pos: [2.6, 0.35, -1.0],
            pickable: true, castShadow: true, receiveShadow: true
        },
        {
            id: "gold_ring", name: "金环（圆环体）",
            geometry: "torus", params: { radius: 0.45, tube: 0.09, segU: 96, segV: 32 },
            // 圆环体默认躺在 XZ 平面，绕 X 转 90° 立起来正对观众
            material: "gold", pos: [2.6, 1.24, -1.0], rot: [90, 0, 0],
            pickable: true, castShadow: true, receiveShadow: true
        },

        // ---- 前景：木箱（法线贴图，选做 E1）----
        {
            id: "wood_box", name: "木箱（法线/凹凸贴图）",
            geometry: "box", params: { width: 0.85, height: 0.85, depth: 0.85 },
            material: "wood", pos: [0.35, 0.425, 2.35], rot: [0, 22, 0],
            pickable: true, castShadow: true, receiveShadow: true
        },

        // ---- 前景：玻璃球（半透明，选做 E2）----
        {
            id: "glass_ball", name: "玻璃球（半透明）",
            geometry: "sphere", params: { radius: 0.45, segU: 64, segV: 32 },
            material: "glass", pos: [1.95, 0.45, 2.55],
            pickable: true, castShadow: false, receiveShadow: true
        },

        // ---- 台灯（灯杆 + 灯罩；点光源挂在灯罩下方）----
        {
            id: "lamp_stem", name: "台灯杆",
            geometry: "cylinder", params: { radius: 0.035, height: 1.6, seg: 24 },
            material: "lampMetal", pos: [-3.4, 0.8, 2.8],
            pickable: true, castShadow: true, receiveShadow: true
        },
        {
            id: "lamp_shade", name: "台灯罩（锥台）",
            geometry: "frustum", params: { radiusBottom: 0.40, radiusTop: 0.30, height: 0.56, seg: 48, caps: false },
            material: "lampShade", pos: [-3.4, 1.83, 2.8],
            // 灯罩参与两趟投影：对点光，侧面被罩住、光只能从上下开口漏出去；
            // 对窗光，罩高 0.56 已超过漏光临界高度 0.45，投出的是实心锥台影（不会再出现带亮洞的甜甜圈）。
            pickable: true, castShadow: true, receiveShadow: false
        },
        {
            id: "lamp_bulb", name: "台灯灯泡（自发光）",
            geometry: "sphere", params: { radius: 0.055, segU: 24, segV: 16 },
            material: "bulb", pos: [-3.4, 1.86, 2.8],
            pickable: true, castShadow: false, receiveShadow: false
        },
        {
            // 阴影辅助圆盘：开口灯罩在窗光阴影图里会留下一个大空洞（光从开口穿过的投影），
            // 用这个只进阴影 pass、不进主 pass 的圆盘把投影补实。它不参与点光阴影，不挡灯向下的光。
            id: "lamp_shade_cap", name: "灯罩投影辅助面",
            geometry: "cylinder", params: { radius: 0.40, height: 0.02, seg: 48 },
            material: "lampMetal", pos: [-3.4, 1.55, 2.8],
            pickable: false, shadowOnly: true, castShadowPoint: false, receiveShadow: false
        },

        // ---- 后墙窗户：方向光的可见来源。位置与窗光方向一致（-Z 墙、偏 -X、高处），
        // 光朝 +X/+Z 方向传播，与房间内斜影方向不冲突。窗框和玻璃都不投影。
        {
            id: "window_frame", name: "窗户（窗框）",
            geometry: "box", params: { width: 2.0, height: 1.35, depth: 0.12 },
            material: "windowFrame", pos: [-3.8, 3.75, -5.92],
            pickable: true, castShadow: false, receiveShadow: false
        },
        {
            id: "window_glass", name: "窗户（发光玻璃）",
            geometry: "box", params: { width: 1.72, height: 1.07, depth: 0.06 },
            material: "windowGlow", pos: [-3.8, 3.75, -5.85],
            pickable: true, castShadow: false, receiveShadow: false
        }
    ];

    return { camera, ambient, materials, lights, objects };
})();
