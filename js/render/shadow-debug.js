// shadow-debug.js — 把方向光的阴影深度图铺在屏幕左下角，用于现场验证"第一遍渲染"的结果。
// 关掉 V 就完全不影响正式出图，所以它是纯调试用的叠加层。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Render = AP3.Render || {};

AP3.Render.ShadowDebug = function (gl, opts) {
    const o = opts || {};
    const program = new AP3.Core.Program(gl, AP3.Render.Shaders.shadowDebug.vs,
        AP3.Render.Shaders.shadowDebug.fs, { tag: "shadow-debug" });

    // [-1,1]² 的四边形
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
        -1, -1, 1, -1, -1, 1, 1, 1
    ]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    const boxPx = o.boxPx || 300;
    const padPx = o.padPx || 14;

    /**
     * @param {WebGLTexture} texture 深度纹理
     * @param {object} cfg {near, far}
     */
    function draw(texture, cfg) {
        if (!texture) return 0;
        const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
        const c = cfg || {};
        let centerX, centerY, scaleX, scaleY;
        if (c.full) {
            // 全屏模式：排查阴影图内容时用
            centerX = 0; centerY = 0; scaleX = 1; scaleY = 1;
        } else {
            const halfW = boxPx * 2 / W;
            const halfH = boxPx * 2 / H;
            scaleX = halfW * 0.5; scaleY = halfH * 0.5;
            centerX = -1 + (padPx + boxPx * 0.5) * 2 / W;
            centerY = -1 + (padPx + boxPx * 0.5) * 2 / H;
        }

        program.use();
        program.setVec2("uCenter", [centerX, centerY]);
        program.setVec2("uScale", [scaleX, scaleY]);
        program.setFloat("uDNear", c.dNear !== undefined ? c.dNear : 0.30);
        program.setFloat("uDFar", c.dFar !== undefined ? c.dFar : 0.82);
        program.setTex("uShadowMap", 0, texture, gl.TEXTURE_2D);

        const depthWas = gl.isEnabled(gl.DEPTH_TEST);
        const blendWas = gl.isEnabled(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);
        gl.bindVertexArray(vao);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.bindVertexArray(null);
        if (depthWas) gl.enable(gl.DEPTH_TEST);
        if (blendWas) gl.enable(gl.BLEND);
        return 1;
    }

    return { draw, boxPx };
};
