// material.js — 材质：参数集合 + 一次性上传为 uniform
// 设计要点：
//   * 材质只描述"表面长什么样"（颜色 / 高光 / 贴图 / 反射率 / 透明度），
//     不含光源与相机 —— 换一种着色模型或加一层阴影，材质数据不用改；
//   * 所有字段都有默认值，配置里只写关心的那几项；
//   * 上传时对"没启用的贴图"绑定 1×1 兜底纹理，着色器里就不用写一堆分支判断。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Scene = AP3.Scene || {};

AP3.Scene.Material = (function () {

    // 纹理单元分配（全项目统一，避免不同 pass 抢单元）
    //  0 漫反射 · 1 法线 · 2 环境立方图 · 3 方向光阴影 · 4 点光影 · 5 凹凸高度图
    const UNITS = { DIFFUSE: 0, NORMAL: 1, ENV: 2, SHADOW: 3, POINT_SHADOW: 4, BUMP: 5 };

    const DEFAULTS = {
        ka: [0.14, 0.14, 0.16],     // 环境光反射系数（Phong 的环境项）
        kd: [1.0, 1.0, 1.0],        // 漫反射系数（也是"漫反射颜色"的乘子）
        ks: [0.35, 0.35, 0.38],     // 镜面反射系数
        shininess: 48,              // 高光指数 n：越大高光越集中
        emissive: [0, 0, 0],        // 自发光（灯罩、灯芯）
        diffuseTex: null,           // textures 配置里的 key
        normalTex: null,            // 切线空间法线贴图
        bumpTex: null,              // 高度图（凹凸贴图用，与 normalTex 二选一）
        normalStrength: 1.0,
        reflectivity: 0.0,          // 0 = 无环境反射，1 = 全反射（镜面球）
        roughness: 0.35,            // 0 光滑（锐利反射）→ 1 粗糙（模糊反射）
        envIntensity: 1.0,
        opacity: 1.0,
        uvScale: [1, 1],
        shadingModel: 0,            // 0 Phong / 1 Blinn-Phong / 2 Toon
        doubleSided: false,
        flatShading: false
    };

    function create(cfg) {
        const c = cfg || {};
        const m = Object.assign({}, DEFAULTS, c);
        // 数组字段要深拷贝，避免多个物体共享同一个数组后被面板改乱
        m.ka = (c.ka || DEFAULTS.ka).slice();
        m.kd = (c.kd || DEFAULTS.kd).slice();
        m.ks = (c.ks || DEFAULTS.ks).slice();
        m.emissive = (c.emissive || DEFAULTS.emissive).slice();
        m.uvScale = (c.uvScale || DEFAULTS.uvScale).slice();
        m.id = c.id || "material";
        m.name = c.name || c.id || "材质";

        m.clone = function () {
            const copy = create(Object.assign({}, m, { id: m.id, name: m.name }));
            return copy;
        };

        /** 面板改参数用：只允许改已知字段，避免拼错键名悄悄失效。 */
        m.set = function (key, value) {
            if (!(key in DEFAULTS)) {
                console.warn("材质未知字段: " + key);
                return m;
            }
            m[key] = value;
            return m;
        };

        /**
         * 上传材质 uniform。
         * @param {object} p Program
         * @param {object} ctx {texture(key)->WebGLTexture|null, white, flatNormal, envTexture}
         */
        m.upload = function (p, ctx) {
            p.setVec3("uKa", m.ka);
            p.setVec3("uKd", m.kd);
            p.setVec3("uKs", m.ks);
            p.setFloat("uShininess", m.shininess);
            p.setVec3("uEmissive", m.emissive);
            p.setFloat("uOpacity", m.opacity);
            p.setVec2("uUVScale", m.uvScale);
            p.setInt("uShadingModel", m.shadingModel);
            p.setFloat("uNormalStrength", m.normalStrength);
            p.setFloat("uReflectivity", m.reflectivity);
            p.setFloat("uRoughness", m.roughness);
            p.setFloat("uEnvIntensity", m.envIntensity);

            const dtex = m.diffuseTex ? ctx.texture(m.diffuseTex) : null;
            p.setTex("uDiffuseTex", UNITS.DIFFUSE, dtex || ctx.white, ctx.gl.TEXTURE_2D);
            p.setBool("uHasDiffuseTex", !!dtex);

            const ntex = m.normalTex ? ctx.texture(m.normalTex) : null;
            p.setTex("uNormalTex", UNITS.NORMAL, ntex || ctx.flatNormal, ctx.gl.TEXTURE_2D);
            p.setBool("uHasNormalTex", !!ntex);

            // 凹凸贴图（高度图）单独占一个单元，避免和法线贴图抢同一个 unit
            const btex = m.bumpTex ? ctx.texture(m.bumpTex) : null;
            p.setTex("uBumpTex", UNITS.BUMP, btex || ctx.white, ctx.gl.TEXTURE_2D);
            p.setBool("uHasBumpTex", !!btex);

            if (ctx.envTexture) {
                p.setTex("uEnvMap", UNITS.ENV, ctx.envTexture, ctx.gl.TEXTURE_CUBE_MAP);
                p.setBool("uHasEnvMap", true);
            } else {
                p.setBool("uHasEnvMap", false);
            }
            return m;
        };

        return m;
    }

    return { create, UNITS, DEFAULTS };
})();
