// app-config.js — 全局静态配置（渲染常量 / 资源路径 / 场景无关的默认值）
// 约定：这里只放"不该在运行中被改写"的数据与默认值；
//       运行期可变的参数（滑条值、选中物体、开关）统一放在 AP3.App.state（见 main.js）。

"use strict";
window.AP3 = window.AP3 || {};

AP3.Config = {

    // ---------------------------------------------------------------- 版本
    version: "0.1.0",
    title: "AP3 光照与纹理场景 · 光影展厅",

    // ---------------------------------------------------------------- 画布
    canvas: {
        id: "glcanvas",
        maxPixelRatio: 1,     // 固定 1：窗口 1680×940 在 150% 缩放下会画成 2520×1410（355 万像素），
                              // 再乘 1.5 只是把 PCF/环境反射的采样量翻 2.25 倍，肉眼几乎看不出差别
        background: [0.030, 0.035, 0.045, 1.0]
    },

    // ---------------------------------------------------------------- 资源
    // 纹理统一从这里取，渲染器不认识具体文件名
    textures: {
        floor: "textures/floor_tiles.jpg",
        wall: "textures/wall_plaster.jpg",
        wood: "textures/wood.jpg",
        woodNormal: "textures/wood_normal.png",
        woodHeight: "textures/wood_height.png",
        marble: "textures/marble.jpg",
        lampshade: "textures/lampshade.jpg"
    },

    // 立方体环境贴图 6 面（顺序与 createTextureCube 一致）
    envFaces: [
        "env/px.png", "env/nx.png", "env/py.png", "env/ny.png", "env/pz.png", "env/nz.png"
    ],

    // ---------------------------------------------------------------- 着色器
    shader: {
        maxLights: 4,          // 光源数组上限（与 GLSL 里 MAX_LIGHTS 常量必须一致）
        maxShadowLights: 2     // 同时支持的方向光阴影数（1 = 主光；点光影单独一套）
    },

    // ---------------------------------------------------------------- 渲染
    render: {
        fov: 45,
        near: 0.1,
        far: 80,
        exposure: 1.0,
        gamma: 1.0,            // 着色器里做 1/gamma 校正；1.0 表示不额外提亮
        shadowMapSize: 2048,
        shadowOrthoScale: 1.15, // 阴影正交范围 = 场景半径 × 系数
        shadowBias: 0.0035,
        shadowPcfRadius: 1,     // 3×3
        shadowNormalOffset: 0.02,
        pointShadowSize: 1024,
        msaa: true
    },

    // ---------------------------------------------------------------- 提示
    help: [
        ["鼠标左键拖动", "环绕视角"],
        ["鼠标左键单击", "拾取物体"],
        ["鼠标中键拖动", "平移视角"],
        ["滚轮", "缩放"],
        ["1 / 2 / 3", "切换 环境光 / 漫反射 / 镜面 分量"],
        ["0", "三分量全开"],
        ["N", "表面细节轮换：关闭 → 法线贴图 → 凹凸贴图"],
        ["B / T", "Blinn-Phong / Toon 分屏对比"],
        ["C", "循环对比模式：无 → 法线 → 着色"],
        ["S", "阴影开关"],
        ["V", "阴影深度图可视化"],
        ["P", "点光阴影开关"],
        ["空格", "暂停 / 继续自动旋转"],
        ["Esc", "取消选中"],
        ["R", "重置视角"],
        ["H", "打开 / 关闭本帮助"]
    ]
};

// 命名空间占位（各模块按加载顺序挂载，缺一个也不至于抛引用错误）
AP3.Core = AP3.Core || {};
AP3.Geo = AP3.Geo || {};
AP3.Scene = AP3.Scene || {};
AP3.Render = AP3.Render || {};
AP3.UI = AP3.UI || {};
AP3.App = AP3.App || {};
