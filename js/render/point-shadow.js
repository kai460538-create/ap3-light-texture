// point-shadow.js — 点光源的 6 面阴影贴图（选做 E2）
//
// 方向光只要一张正交深度图；点光向四周发光，所以要用**以灯为中心的 6 面贴图**：
// 把相机放在灯泡位置，分别朝 +X/-X/+Y/-Y/+Z/-Z 六个方向各渲一张 90° 透视图。
// 主 pass 里拿到"片元 → 灯泡"的方向，按立方图规则算出面号与面内 uv，采样后比较距离。
//
// 两个实现上的坑（都实测过）：
//   1) WebGL2 里 DEPTH_COMPONENT24 的 cube 贴图采样不完整，读回来恒为 0；
//   2) 只挂深度附件的 FBO 必须 drawBuffers([NONE]) + readBuffer(NONE)，否则渲染被静默丢弃。
// 因此这里把 6 面并排渲进一张 2D 图集（6×1 宫格），并且用**颜色**存"到灯的距离"
// （RGBA16F，不支持则 RGBA8 退化为 8 位量化），比存 z 更直观、也不用做面轴余弦折算。
//
// 另一个容易忽略的坑：灯的坐标不能落在任何投影体内部。台灯杆是半径 0.07 的圆柱，
// 早先把点光放在杆内（y=1.55，杆顶 y=1.6），六面看到的全是杆内壁（距离仅 0.07 m），
// 全场片元都被判成"被遮挡"，灯光暖斑整片消失。现在灯移到杆上方 y=1.72。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Render = AP3.Render || {};

AP3.Render.PointShadow = function (gl, opts) {
    const C = AP3.Config;
    const o = opts || {};

    const program = new AP3.Core.Program(gl, AP3.Render.Shaders.pointDepth.vs,
        AP3.Render.Shaders.pointDepth.fs, { tag: "point-shadow" });

    let size = o.size || C.render.pointShadowSize || 1024;
    const FACE_COUNT = 6;

    // 六个朝向 + up。渲出来的面内坐标必须与着色器 pointFaceUV() 一致：
    // 面内 u 沿相机右方向增、v 沿相机上方向增。
    const FACES = [
        { dir: [1, 0, 0], up: [0, -1, 0] },      // +X：右 = -z，上 = -y
        { dir: [-1, 0, 0], up: [0, -1, 0] },     // -X：右 = +z，上 = -y
        { dir: [0, 1, 0], up: [0, 0, -1] },      // +Y：右 = +x，上 = -z
        { dir: [0, -1, 0], up: [0, 0, 1] },      // -Y：右 = +x，上 = +z
        { dir: [0, 0, 1], up: [0, -1, 0] },      // +Z：右 = +x，上 = -y
        { dir: [0, 0, -1], up: [0, -1, 0] }      // -Z：右 = -x，上 = -y
    ];

    // RGBA16F 才能存够精度；扩展不支持就退回 RGBA8（配合更大的 bias）
    const floatRT = !!gl.getExtension("EXT_color_buffer_float");
    const colorFmt = floatRT ? gl.RGBA16F : gl.RGBA8;
    const colorType = floatRT ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;

    let tex = null, fbo = null, depthRb = null;

    // 6 面按 3 列 2 行摆进一张 2D 图集：2048² 时整图 6144×4096，
    // 仍在常见的 MAX_TEXTURE_SIZE（8192）以内；6×1 排法会到 12288 而溢出。
    const COLS = 3, ROWS = 2;

    function atlasWidth() { return size * COLS; }
    function atlasHeight() { return size * ROWS; }

    function createTarget(s) {
        if (tex) gl.deleteTexture(tex);
        if (fbo) gl.deleteFramebuffer(fbo);
        if (depthRb) gl.deleteRenderbuffer(depthRb);

        tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, colorFmt, s * COLS, s * ROWS, 0, gl.RGBA, colorType, null);
        // 距离值必须 NEAREST，插值会在面与面的接缝处造出假阴影
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindTexture(gl.TEXTURE_2D, null);

        // 深度附件：没有它深度测试形同虚设，后画的物体总会覆盖先画的
        depthRb = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, depthRb);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, s * COLS, s * ROWS);
        gl.bindRenderbuffer(gl.RENDERBUFFER, null);

        fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRb);
        gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return { tex, fbo };
    }

    const info = {
        texture: null,
        pos: [0, 0, 0],
        far: 8,
        size,
        faces: FACE_COUNT,
        atlas: [0, 0],
        casters: 0,
        halfFloat: floatRT
    };

    /** 整张图集清成 1.0（"无限远、完全受光"）。 */
    function clearAtlas() {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.viewport(0, 0, atlasWidth(), atlasHeight());
        gl.clearColor(1.0, 0.0, 0.0, 1.0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    function setSize(s) {
        // 图集整幅不能超过驱动的最大纹理尺寸，超了就整幅失效（采样恒为 0）
        const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
        while (s > 64 && (s * COLS > maxTex || s * ROWS > maxTex)) s /= 2;
        s = Math.floor(s);

        if (s === size) return;
        size = s;
        const t = createTarget(size);
        tex = t.tex;
        fbo = t.fbo;
        info.texture = tex;
        info.size = size;
        info.atlas = [atlasWidth(), atlasHeight()];
        clearAtlas();
    }

    // 构造时就建好：主 pass 的 sampler2D 必须绑到一张完整贴图，
    // 未绑定时会落到纹理单元 0 的漫反射贴图上，整帧画黑。
    {
        const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
        while (size > 64 && (size * COLS > maxTex || size * ROWS > maxTex)) size /= 2;
        size = Math.floor(size);
        const t = createTarget(size);
        tex = t.tex;
        fbo = t.fbo;
        info.texture = tex;
        info.atlas = [atlasWidth(), atlasHeight()];
        clearAtlas();
    }

    /** 用点光视角渲染 6 面（并排渲进同一张 2D 图集）。 */
    function render(light, scene) {
        if (!light || !light.castShadow) return info;

        const far = Math.max(light.range || 6, 1.0);
        const pos = light.pos;
        const near = 0.02;

        if (!tex) { const t = createTarget(size); tex = t.tex; fbo = t.fbo; }

        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LESS);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
        gl.disable(gl.CULL_FACE);    // 两面都写，单层平面（地面/墙）从灯侧看可能正好是背面

        gl.viewport(0, 0, atlasWidth(), atlasHeight());
        gl.clearColor(1.0, 0.0, 0.0, 1.0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

        program.use();
        const proj = perspective(90, 1, near, far);
        program.setVec3("uLightPos", pos);
        program.setFloat("uFar", far);

        const casters = scene.objects.filter(obj => obj.castShadow && obj.castShadowPoint !== false && obj.visible);

        for (let f = 0; f < FACE_COUNT; f++) {
            const face = FACES[f];
            const target = [pos[0] + face.dir[0], pos[1] + face.dir[1], pos[2] + face.dir[2]];
            const view = lookAt(pos, target, face.up);
            const vp = mult(proj, view);

            // 每个面画进图集的第 f 格（3 列 2 行；90° 透视、正方形视口）
            gl.viewport((f % COLS) * size, (f < COLS ? 0 : size), size, size);
            program.setMat4("uVP", vp);
            for (const obj of casters) {
                program.setMat4("uModel", obj.model);
                obj.mesh.draw();
            }
        }

        // 还原
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.enable(gl.CULL_FACE);
        gl.cullFace(gl.BACK);
        gl.depthFunc(gl.LEQUAL);

        info.texture = tex;
        info.pos = pos;
        info.far = far;
        info.size = size;
        info.faces = FACE_COUNT;
        info.atlas = [atlasWidth(), atlasHeight()];
        info.casters = casters.length;
        info.fbStatus = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        info.glError = gl.getError();
        return info;
    }

    function dispose() {
        if (fbo) gl.deleteFramebuffer(fbo);
        if (tex) gl.deleteTexture(tex);
        if (depthRb) gl.deleteRenderbuffer(depthRb);
        program.dispose();
    }

    return { render, setSize, info: () => info, getSize: () => size, texture: () => tex, dispose };
};
