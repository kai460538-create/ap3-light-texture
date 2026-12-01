// shadow-map.js — 方向光的阴影贴图（第一遍渲染）
//
// 流程：把相机换到光源位置、用正交投影把整个展厅框住，只写深度 → 得到一张深度图。
// 主 pass 里把世界坐标投到这个光源视角的裁剪空间，比较深度就能判断"这一点是否被挡住"。
// 正交投影是关键：方向光没有位置概念，用平行光的包围盒即可，不需要透视。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Render = AP3.Render || {};

AP3.Render.ShadowMap = function (gl, opts) {
    const C = AP3.Config;
    const o = opts || {};

    const program = new AP3.Core.Program(gl, AP3.Render.Shaders.depth.vs, AP3.Render.Shaders.depth.fs,
        { tag: "shadow-depth" });

    let size = o.size || C.render.shadowMapSize;
    let rt = createTarget(size);

    function createTarget(s) {
        return AP3.Core.GL.createRenderTarget(gl, {
            width: s, height: s,
            color: null,          // 只要深度
            depth: true,
            depthTexture: true    // 深度要当纹理采样，所以不能用 renderbuffer
        });
    }

    /** 运行时改贴图尺寸（面板里有 512/1024/2048/4096）。 */
    function setSize(s) {
        if (s === size) return;
        size = s;
        gl.deleteFramebuffer(rt.fbo);
        gl.deleteTexture(rt.depth);
        rt = createTarget(s);
    }

    // 供主 pass 采样用的信息（每帧刷新）
    const info = {
        texture: rt.depth,
        matrix: null,     // proj * view（光源视角）
        texel: [1 / size, 1 / size],
        size,
        dnear: 0.0,       // 场景在深度图里占的归一化深度区间（可视化用）
        dfar: 1.0
    };

    /** 光源视角的正交投影：把所有会投影的物体都框进 [-half, half]。 */
    function lightMatrices(light, scene) {
        const b = scene.bounds();
        const dir = normalize(light.dir);                // 光的传播方向
        const dist = b.radius * 2.4 + 2.0;
        const eye = [
            b.center[0] - dir[0] * dist,
            b.center[1] - dir[1] * dist,
            b.center[2] - dir[2] * dist
        ];
        // 方向几乎与 up 平行时换一个 up，避免 lookAt 退化
        const up = Math.abs(dir[1]) > 0.98 ? [0, 0, 1] : [0, 1, 0];
        const view = lookAt(eye, b.center, up);
        const half = b.radius * (C.render.shadowOrthoScale || 1.15);
        const near = 0.05, far = dist * 2.0;
        const proj = ortho(-half, half, -half, half, near, far);

        // 正交投影的深度随"沿光线走的距离"线性变化，所以场景占用的深度区间可以直接算出来：
        // 最近的物体在 dist-radius，最远在 dist+radius，把它映射成 [dnear, dfar] 交给可视化用。
        const zNear = (dist - b.radius - near) / (far - near);
        const zFar = (dist + b.radius * 1.2 - near) / (far - near);
        return { view, proj, center: b.center, radius: b.radius, dnear: zNear, dfar: zFar };
    }

    /**
     * 渲染阴影贴图。
     * @param {object} light 方向光（AP3.Scene.Light 的 directional）
     * @param {object} scene 场景
     * @returns {object} 本帧的 {texture, matrix, texel, size}
     */
    function render(light, scene) {
        if (!light || !light.castShadow) return info;

        const m = lightMatrices(light, scene);
        const vp = mult(m.proj, m.view);

        gl.bindFramebuffer(gl.FRAMEBUFFER, rt.fbo);
        gl.viewport(0, 0, size, size);
        gl.disable(gl.SCISSOR_TEST);
        gl.disable(gl.BLEND);
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LESS);
        gl.depthMask(true);
        gl.clearDepth(1.0);
        gl.clear(gl.DEPTH_BUFFER_BIT);

        program.use();
        program.setMat4("uVP", vp);

        // castShadowSun === false 的物体（如透光的布灯罩）不写进窗光的阴影图
        const casters = scene.objects.filter(obj => obj.castShadow && obj.castShadowSun !== false && obj.visible);
        gl.disable(gl.CULL_FACE);   // 两面都写深度：墙面/地面是单层平面，从光源侧看可能正好是背面
        for (const obj of casters) {
            program.setMat4("uModel", obj.model);
            obj.mesh.draw();
        }
        gl.enable(gl.CULL_FACE);

        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.depthFunc(gl.LEQUAL);
        gl.cullFace(gl.BACK);

        info.matrix = vp;
        info.casters = casters.length;
        info.dnear = m.dnear;
        info.dfar = m.dfar;
        info.texture = rt.depth;
        info.texel = [1 / size, 1 / size];
        info.size = size;
        return info;
    }

    function dispose() {
        gl.deleteFramebuffer(rt.fbo);
        gl.deleteTexture(rt.depth);
        program.dispose();
    }

    return { render, setSize, dispose, info: () => info, getSize: () => size, texture: () => rt.depth };
};
