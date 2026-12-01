// picker.js — 颜色编码拾取（color-coded picking）
//
// 思路：把每个"可拾取"物体用一个唯一颜色画进离屏帧缓冲（只有颜色 + 深度，没有光照），
// 然后只读回鼠标那**一个像素**的颜色，把 RGB 解成物体编号。
// 好处：拾取代价与场景三角形数量无关，一次 draw + 一次 1×1 readPixels 就够；
// 不需要 CPU 端遍历射线-三角形求交（那种做法在 1.5 万面时也能用，但要自己写加速结构）。
//
// 注意：编码色必须从 1 开始（0 留给"没点到任何东西"的背景），并且要关掉混合 / 关掉 sRGB 转换，
// 否则读回的颜色会被"调色"导致编号错位。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Render = AP3.Render || {};

AP3.Render.Picker = function (gl, opts) {
    const scene = opts.scene;
    const camera = opts.camera;
    const program = new AP3.Core.Program(gl, AP3.Render.Shaders.pick.vs, AP3.Render.Shaders.pick.fs,
        { tag: "pick" });

    let rt = null, rtW = 0, rtH = 0;
    const pixel = new Uint8Array(4);

    // ---------------------------------------------------------------- 编号 ↔ 颜色
    // 编号 = 物体在 scene.objects 里的下标 + 1，因此同一物体每帧颜色稳定。
    function idOf(obj) {
        return scene.objects.indexOf(obj) + 1;
    }

    function colorOf(id) {
        return [(id & 255) / 255, ((id >> 8) & 255) / 255, ((id >> 16) & 255) / 255];
    }

    function ensureTarget(w, h) {
        if (rt && rtW === w && rtH === h) return rt;
        if (rt) {
            gl.deleteFramebuffer(rt.fbo);
            if (rt.colorTexture) gl.deleteTexture(rt.colorTexture);
            if (rt.depth) {
                if (rt.depth instanceof WebGLRenderbuffer) gl.deleteRenderbuffer(rt.depth);
                else gl.deleteTexture(rt.depth);
            }
        }
        rt = AP3.Core.GL.createRenderTarget(gl, {
            width: w, height: h, color: gl.RGBA8, depth: true
        });
        rtW = w; rtH = h;
        return rt;
    }

    /**
     * 拾取：传入**客户端坐标**（e.clientX / e.clientY），返回命中的物体或 null。
     * 内部自己处理 CSS 像素 → 绘制缓冲像素的缩放（devicePixelRatio / zoom）。
     */
    function pick(clientX, clientY, canvas) {
        const rect = canvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;

        const W = gl.drawingBufferWidth;
        const H = gl.drawingBufferHeight;
        const px = Math.floor((clientX - rect.left) * W / rect.width);
        const py = Math.floor((clientY - rect.top) * H / rect.height);
        if (px < 0 || py < 0 || px >= W || py >= H) return null;

        const target = ensureTarget(W, H);

        // 保存会被改动的状态，拾取结束原样恢复，避免影响主渲染
        const prevClear = gl.getParameter(gl.COLOR_CLEAR_VALUE);
        const prevViewport = gl.getParameter(gl.VIEWPORT);
        const blendWas = gl.isEnabled(gl.BLEND);
        const cullWas = gl.isEnabled(gl.CULL_FACE);
        const depthWas = gl.isEnabled(gl.DEPTH_TEST);

        gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
        gl.viewport(0, 0, W, H);
        gl.disable(gl.BLEND);
        gl.disable(gl.SCISSOR_TEST);
        gl.enable(gl.DEPTH_TEST);
        gl.depthMask(true);
        gl.depthFunc(gl.LEQUAL);
        gl.enable(gl.CULL_FACE);
        gl.cullFace(gl.BACK);
        gl.clearColor(0, 0, 0, 1);      // 0 = 没点到东西
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

        program.use();
        program.setMat4("uProj", camera.projMatrix());
        program.setMat4("uView", camera.viewMatrix());

        for (const obj of scene.objects) {
            if (!obj.pickable || !obj.visible) continue;
            program.setMat4("uModel", obj.model);
            program.setVec3("uPickColor", colorOf(idOf(obj)));
            obj.mesh.draw();
        }

        gl.readPixels(px, H - 1 - py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);

        // 还原
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(prevViewport[0], prevViewport[1], prevViewport[2], prevViewport[3]);
        gl.clearColor(prevClear[0], prevClear[1], prevClear[2], prevClear[3]);
        if (blendWas) gl.enable(gl.BLEND); else gl.disable(gl.BLEND);
        if (cullWas) gl.enable(gl.CULL_FACE); else gl.disable(gl.CULL_FACE);
        if (depthWas) gl.enable(gl.DEPTH_TEST); else gl.disable(gl.DEPTH_TEST);

        const id = pixel[0] | (pixel[1] << 8) | (pixel[2] << 16);
        if (id <= 0) return null;
        return scene.objects[id - 1] || null;
    }

    return { pick };
};
