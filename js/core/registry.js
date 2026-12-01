// registry.js — 几何 / 材质 / 着色模型注册表（扩展入口）
// 目的：让"新增一个可用的部件"变成"注册一条名字 → 函数"，渲染代码不需要认识具体几何。
// 用法：
//   AP3.Core.Registry.geometry('torusKnot', o => myTorusKnot(o.radius));
//   AP3.Core.Registry.material('ceramic', {kd:[...], ks:[...]});
//   AP3.Core.Registry.shading('toon', 2);        // 编号必须与 GLSL 里的 uShadingModel 常量一致

"use strict";
window.AP3 = window.AP3 || {};
AP3.Core = AP3.Core || {};

AP3.Core.Registry = (function () {
    const geometries = Object.create(null);
    const materials = Object.create(null);
    const shadings = Object.create(null);

    return {
        /** 注册几何构造器：builder(opt) → {positions, normals, uvs, tangent?, indices} */
        geometry(name, builder) { geometries[name] = builder; return this; },
        buildGeometry(name, opt) {
            const b = geometries[name];
            if (!b) throw new Error("未注册的几何: " + name);
            const spec = b(opt || {});
            // 统一补齐切线（法线贴图要用；已有则跳过）
            if (!spec.tangents) AP3.Geo.computeTangents(spec);
            return spec;
        },
        hasGeometry(name) { return !!geometries[name]; },
        geometryNames() { return Object.keys(geometries); },

        /** 注册材质预设：可以是数据对象，也可以是 cfg => materialCfg 的函数 */
        material(name, preset) { materials[name] = preset; return this; },
        buildMaterial(name, overrides) {
            const p = materials[name];
            if (!p) throw new Error("未注册的材质: " + name);
            const base = (typeof p === "function") ? p(overrides || {}) : Object.assign({}, p);
            return Object.assign({ id: name }, base, overrides || {});
        },

        /** 着色模型编号：0 = Phong，1 = Blinn-Phong，2 = Toon */
        shading(name, index) {
            shadings[name] = index;
            return this;
        },
        shadingIndex(name) {
            const i = shadings[name];
            if (i === undefined) throw new Error("未注册的着色模型: " + name);
            return i;
        }
    };
})();

// ------------------------------------------------------------------ 内置几何
(function registerPrimitives() {
    const P = AP3.Geo.Primitives;
    AP3.Core.Registry
        .geometry("plane", o => P.plane(o.width || 1, o.depth || 1, o))
        .geometry("box", o => P.box(o.width || 1, o.height || 1, o.depth || 1, o))
        .geometry("sphere", o => P.sphere(o.radius || 0.5, o))
        .geometry("torus", o => P.torus(o.radius || 0.6, o.tube || 0.2, o))
        .geometry("cylinder", o => P.cylinder(o.radius || 0.3, o.height || 1, o))
        .geometry("frustum", o => P.frustum(o.radiusBottom || 0.4, o.radiusTop || 0.3, o.height || 1, o))
        .geometry("cone", o => P.cone(o.radius || 0.3, o.height || 1, o))
        // 着色模型（编号与 shaders/phong.js 中的 if 分支一致）
        .shading("phong", 0)
        .shading("blinn", 1)
        .shading("toon", 2);
})();
