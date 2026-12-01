// skybox.js — 天空背景 pass（全屏三角形 + cubemap 查表）
// 只负责"把环境贴图铺满屏幕"，与光照无关；展厅敞顶的缺口就靠它补上。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Render = AP3.Render || {};

AP3.Render.Skybox = function (gl, opts) {
    const o = opts || {};
    const program = new AP3.Core.Program(gl, AP3.Render.Shaders.sky.vs, AP3.Render.Shaders.sky.fs,
        { tag: "sky" });

    // 一个覆盖 NDC [-1,1]² 的大三角形（比两个三角形少一条对角接缝）
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    const envTexture = o.envTexture || null;

    /**
     * 画背景。
     * @param {object} view / proj 相机的矩阵（列主序，直接是 MV.js 的输出）
     * @param {object} camera 需要 position()
     * @param {object} cfg { exposure, intensity }
     * @returns {number} draw call 数（0 或 1）
     */
    function draw(view, proj, camera, cfg) {
        if (!envTexture) return 0;

        const invViewProj = invert4(mult(proj, view));
        if (!invViewProj) return 0;

        const c = cfg || {};
        program.use();
        program.setMat4("uInvViewProj", invViewProj);
        program.setVec3("uCamPos", camera.position());
        program.setFloat("uExposure", c.exposure !== undefined ? c.exposure : 1.0);
        program.setFloat("uSkyIntensity", c.intensity !== undefined ? c.intensity : 1.0);
        program.setTex("uEnvMap", 0, envTexture, gl.TEXTURE_CUBE_MAP);

        // 背景不参与深度：不测深度、也不写深度，主 pass 照常覆盖上来
        const depthWas = gl.isEnabled(gl.DEPTH_TEST);
        const maskWas = gl.getParameter(gl.DEPTH_WRITEMASK);   // depthMask 只是 setter，取值要走 getParameter
        const cullWas = gl.isEnabled(gl.CULL_FACE);
        gl.disable(gl.DEPTH_TEST);
        gl.depthMask(false);
        gl.disable(gl.CULL_FACE);

        gl.bindVertexArray(vao);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindVertexArray(null);

        if (depthWas) gl.enable(gl.DEPTH_TEST);
        gl.depthMask(maskWas);
        if (cullWas) gl.enable(gl.CULL_FACE);
        return 1;
    }

    function available() { return !!envTexture; }

    return { draw, available };
};
