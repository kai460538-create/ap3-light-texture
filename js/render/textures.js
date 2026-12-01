// textures.js — 纹理集合加载（把配置里的路径变成可直接绑定的 WebGL 纹理）
// 统一在这里做"加载 + 上传 + 兜底"，渲染器与材质都只认 key，不认文件路径。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Render = AP3.Render || {};

AP3.Render.Textures = (function () {

    /**
     * @param {WebGL2RenderingContext} gl
     * @param {object} map  {key: url}
     * @param {string[]} envFaces 6 个面的 url
     * @returns {Promise<object>} 纹理集合：{get(key), has(key), white, flatNormal, envTexture}
     */
    function load(gl, map, envFaces) {
        const textures = Object.create(null);
        // file:// 下把路径换成内嵌的 data: URL（见 core/assets.js 的说明）
        const A = AP3.Core.Assets;
        const resolve = (u) => (A ? A.url(u) : u);
        const failed = [];

        const jobs = Object.keys(map).map(async key => {
            try {
                const img = await AP3.Core.GL.loadImage(resolve(map[key]));
                // 用于"贴图本身是 sRGB"的情况：法线/高度图必须保持线性数据，
                // 因此这里只对漫反射类纹理做 sRGB 标记（当前实现统一走线性，够用）。
                textures[key] = AP3.Core.GL.createTexture2D(gl, img, {
                    flipY: true,
                    mipmap: true,
                    wrap: gl.REPEAT
                });
            } catch (e) {
                console.error("纹理加载失败：" + map[key], e);
                failed.push(key);
                textures[key] = null;
            }
        });

        const envJob = (async () => {
            if (!envFaces || !envFaces.length) return null;
            try {
                const imgs = await Promise.all(envFaces.map(u => AP3.Core.GL.loadImage(resolve(u))));
                return AP3.Core.GL.createTextureCube(gl, imgs, { mipmap: true });
            } catch (e) {
                console.error("环境贴图加载失败", e);
                failed.push("env");
                return null;
            }
        })();

        return Promise.all([Promise.all(jobs), envJob]).then(([_, envTexture]) => {
            if (failed.length) {
                console.warn(
                    "[AP3] 有 " + failed.length + " 项资源加载失败：" + failed.join(", ") +
                    "\n  若你是直接双击 index.html（file://），浏览器会禁止 WebGL 读取本地图片：" +
                    "\n    方案 A（推荐）：运行 tools/serve.ps1 起本地服务器后再打开 http://127.0.0.1:8123/index.html" +
                    "\n    方案 B：先执行 python tools/build_assets_js.py 生成内嵌资源，再刷新页面"
                );
            }
            return {
                gl,
                envTexture,
                white: AP3.Core.GL.createSolidTexture(gl, [255, 255, 255, 255]),
                flatNormal: AP3.Core.GL.createFlatNormalTexture(gl),
                failed,
                get(key) { return key ? (textures[key] || null) : null; },
                has(key) { return !!textures[key]; },
                keys() { return Object.keys(textures); }
            };
        });
    }

    return { load };
})();
