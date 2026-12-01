// outline.js — 选中描边（反向外壳）
// 与被选物体同网格、同变换，只画背面并沿法线外扩若干像素，因此不产生额外几何数据。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Render = AP3.Render || {};

AP3.Render.Outline = function (gl, opts) {
    const o = opts || {};
    const program = new AP3.Core.Program(gl, AP3.Render.Shaders.outline.vs, AP3.Render.Shaders.outline.fs,
        { tag: "outline" });

    const color = o.color || [0.36, 0.68, 1.0, 1.0];
    const widthPx = o.widthPx !== undefined ? o.widthPx : 2.4;

    // 样式可变：面板的滑条 / 颜色选择器直接改这两个量，不必重建 program
    let widthPx_cur = widthPx;
    let color_cur = [color[0], color[1], color[2], color.length > 3 ? color[3] : 1.0];
    function setWidthPx(v) { widthPx_cur = v; }
    function setColor(c) { color_cur = [c[0], c[1], c[2], c.length > 3 ? c[3] : 1.0]; }

    /**
     * 画一个物体的描边。调用前主 pass 必须已经画完（深度缓冲里已有场景）。
     * 返回绘制的 draw call 数（0 或 1）。
     */
    function draw(obj, camera, view, proj) {
        if (!obj) return 0;

        program.use();
        program.setMat4("uProj", proj);
        program.setMat4("uView", view);
        program.setMat4("uModel", obj.model);
        program.setMat3("uNormalMat", obj.normalMat);
        program.setVec2("uViewportSize", [gl.drawingBufferWidth, gl.drawingBufferHeight]);
        program.setFloat("uOutlinePx", widthPx_cur);
        program.setVec4("uOutlineColor", color_cur);

        const depthWas = gl.isEnabled(gl.DEPTH_TEST);
        const blendWas = gl.isEnabled(gl.BLEND);
        const cullWas = gl.isEnabled(gl.CULL_FACE);
        const colorMaskWas = gl.getParameter(gl.COLOR_WRITEMASK);

        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LEQUAL);
        gl.enable(gl.CULL_FACE);

        // 深度预写：把物体正面写进深度缓冲（只写深度、不写颜色）。
        // 不透明物体在主 pass 里已经写了深度，不需要这一步；
        // 半透明物体（玻璃球）主 pass 不写深度，没有这层遮挡的话反向外壳的背面会整片糊在屏幕上。
        const needPrepass = obj.material && obj.material.opacity < 0.999;
        if (needPrepass) {
            gl.colorMask(false, false, false, false);
            gl.cullFace(gl.BACK);
            gl.depthMask(true);
            obj.mesh.draw();
            gl.colorMask(colorMaskWas[0], colorMaskWas[1], colorMaskWas[2], colorMaskWas[3]);
        }

        gl.depthMask(false);          // 描边不该写深度，否则会挡住后续透明物体
        gl.cullFace(gl.FRONT);        // 只画背面 → 只在轮廓外侧露出
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

        obj.mesh.draw();

        // 还原共享状态
        gl.cullFace(gl.BACK);
        gl.depthMask(true);
        if (!depthWas) gl.disable(gl.DEPTH_TEST);
        if (!blendWas) gl.disable(gl.BLEND);
        if (!cullWas) gl.disable(gl.CULL_FACE);
        return needPrepass ? 2 : 1;
    }

    return { draw, setWidthPx, setColor, widthPx: () => widthPx_cur };
};
