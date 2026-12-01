// renderer.js — 渲染管线编排
// P1 版本只做主 pass，但结构已经按"多 pass"设计：
//   frame() 里依次调用 updateState → drawMainPass()，
//   阴影 / 拾取 / 描边 / 分屏对比 都会以"再插一个 pass"的方式加入，不改动已有代码。
// 所有 pass 都遵守同一套 uniform 约定（见 shaders/phong.js 顶部注释）。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Render = AP3.Render || {};

AP3.Render.Renderer = function (gl, opts) {
    const C = AP3.Config;
    const scene = opts.scene;
    const camera = opts.camera;
    const state = opts.state;
    const texSet = opts.textures;

    const SH = AP3.Render.Shaders;

    // 表面细节模式编号（与 shaders/phong.js 里 surfaceNormal 的分支一致）
    const NORMAL_MODES = { off: 0, normal: 1, bump: 2 };

    const programs = {
        phong: new AP3.Core.Program(gl, SH.phong.vs, SH.phong.fs, {
            tag: "phong",
            defines: { MAX_LIGHTS: C.shader.maxLights }
        })
    };

    // 材质上传需要的上下文（TextureSet + 兜底纹理）
    const texCtx = {
        gl,
        white: texSet.white,
        flatNormal: texSet.flatNormal,
        envTexture: texSet.envTexture,
        texture: key => texSet.get(key)
    };

    const stats = {
        drawCalls: 0,
        shadowCasters: 0,   // 方向光阴影 pass 画了几个物体（两遍渲染的第一遍）
        pointCasters: 0,    // 点光立方体阴影这一遍画了几个（×6 面）
        triangles: 0,
        frameMs: 0
    };

    const IDENT4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

    // 阴影贴图（第一遍）与它的可视化叠加层
    const shadowMap = new AP3.Render.ShadowMap(gl, {
        size: (state.shadow && state.shadow.size) || C.render.shadowMapSize
    });
    const shadowDebug = new AP3.Render.ShadowDebug(gl);

    // 点光立方体阴影（E2）：6 面深度图，尺寸独立于方向光那张
    const pointShadow = new AP3.Render.PointShadow(gl, {
        size: (state.pointShadow && state.pointShadow.size) || C.render.pointShadowSize
    });

    // ---------------------------------------------------------------- 全局状态 → uniform
    function applyFrameUniforms(p, view, proj, shadingOverride) {
        p.setMat4("uProj", proj);
        p.setMat4("uView", view);
        p.setVec3("uCamPos", camera.position());
        // E3 分屏对比：某一侧强制使用指定着色模型（-1 = 用材质自己的）
        p.setInt("uShadingOverride", shadingOverride === undefined ? -1 : shadingOverride);

        const amb = scene.getAmbient();
        p.setVec3("uAmbientSky", amb.sky);
        p.setVec3("uAmbientGround", amb.ground);
        p.setFloat("uAmbientIntensity", amb.intensity);

        const lighting = state.lighting;
        p.setBool("uUseAmbient", lighting.useAmbient);
        p.setBool("uUseDiffuse", lighting.useDiffuse);
        p.setBool("uUseSpecular", lighting.useSpecular);
        p.setFloat("uExposure", lighting.exposure);
        p.setInt("uToonSteps", lighting.toonSteps);

        // 表面细节模式（全局开关，材质只决定"有没有这张图"）
        p.setInt("uNormalMode", NORMAL_MODES[state.surface ? state.surface.mode : "normal"]);

        // 环境贴图反射的全局强度（材质自身的 reflectivity 在其上传时单独设置）
        p.setFloat("uEnvGlobal", state.env ? state.env.reflection : 1.0);

        // 阴影：开关 + 光源视角矩阵 + 采样参数
        const sh = state.shadow || {};
        p.setBool("uShadowEnabled", !!(sh.enabled && shadowMap));
        if (shadowMap) {
            const si = shadowMap.info();
            p.setTex("uShadowMap", AP3.Scene.Material.UNITS.SHADOW, si.texture, gl.TEXTURE_2D);
            p.setMat4("uShadowMatrix", si.matrix || IDENT4);
            p.setVec2("uShadowTexel", si.texel);
        }
        p.setFloat("uShadowBias", sh.bias !== undefined ? sh.bias : C.render.shadowBias);
        p.setFloat("uShadowNormalOffset", sh.normalOffset !== undefined ? sh.normalOffset : C.render.shadowNormalOffset);
        p.setFloat("uShadowSoft", sh.soft !== undefined ? sh.soft : (C.render.shadowPcfRadius || 1.0));

        // 点光阴影：哪盏灯投影、立方图、近远面与偏移
        const ps = state.pointShadow || {};
        const psi = pointShadow.info();
        let pointLightIndex = -1;
        if (ps.enabled !== false) {
            scene.lights.forEach((l, i) => {
                if (l.type === 1 && l.castShadow && pointLightIndex < 0) pointLightIndex = i;
            });
        }
        p.setBool("uPointShadowEnabled", !!ps.enabled && pointLightIndex >= 0 && !!psi.texture);
        p.setInt("uPointShadowLight", pointLightIndex);
        if (psi.texture) {
            p.setTex("uPointShadowMap", AP3.Scene.Material.UNITS.POINT_SHADOW, psi.texture, gl.TEXTURE_2D);
        }
        p.setFloat("uPointShadowNear", psi.near || 0.05);
        p.setFloat("uPointShadowFar", psi.far || 8);
        p.setFloat("uPointShadowBias", ps.bias !== undefined ? ps.bias : 0.010);

        // 光源：每帧整组上传（允许光源位置/强度在运行时被拖拽）
        const packed = AP3.Scene.Light.pack(scene.lights, C.shader.maxLights);
        p.setInt("uLightCount", packed.count);
        p.setIntArray("uLightType", packed.types);
        p.setVec3Array("uLightPos", packed.pos);
        p.setVec3Array("uLightDir", packed.dir);
        p.setVec4Array("uLightColor", packed.color);
        p.setFloatArray("uLightRange", packed.range);
    }

    // ---------------------------------------------------------------- 主 pass
    function drawMainPass(view, proj, shadingOverride) {
        const p = programs.phong;
        p.use();
        applyFrameUniforms(p, view, proj, shadingOverride);

        const selectedId = state.pick && state.pick.selectedId;

        // 不透明 → 透明（透明按距离降序，混合才正确）
        const list = scene.opaque().concat(scene.transparent(camera.position()));

        for (const obj of list) {
            if (obj.shadowOnly) continue;      // 阴影辅助物体不进主 pass
            const mat = obj.material;
            p.setMat4("uModel", obj.model);
            p.setMat3("uNormalMat", obj.normalMat);
            p.setBool("uReceiveShadow", obj.receiveShadow !== false);


            mat.upload(p, texCtx);

            const transparent = mat.opacity < 1.0;
            if (transparent) {
                gl.enable(gl.BLEND);
                gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
                gl.depthMask(false);
            }
            if (transparent && mat.doubleSided) {
                // 透明双面体：先画背面（剔除正面），再画正面（剔除背面）。
                // 顺序反过来的话，正面先写入的混合色会盖住背面，玻璃看起来像塑料。
                gl.enable(gl.CULL_FACE);
                gl.cullFace(gl.FRONT);
                obj.mesh.draw();
                gl.cullFace(gl.BACK);
                obj.mesh.draw();
                stats.drawCalls += 2;
            } else {
                if (mat.doubleSided) gl.disable(gl.CULL_FACE);   // 灯罩/纸片等单层物体
                obj.mesh.draw();
                if (mat.doubleSided) gl.enable(gl.CULL_FACE);
                stats.drawCalls++;
            }
            if (transparent) {
                gl.depthMask(true);
                gl.disable(gl.BLEND);
            }
        }
    }

    // ---------------------------------------------------------------- 天空背景 pass
    // 用 cubemap 铺满屏幕，补上展厅敞顶看不到天空的问题；同时让"环境贴图"这张资源有肉眼可见的证据。
    const skybox = new AP3.Render.Skybox(gl, { envTexture: texSet.envTexture });

    function drawSkyPass(view, proj) {
        if (!state.env || state.env.sky === false) return;
        stats.drawCalls += skybox.draw(view, proj, camera, {
            exposure: state.lighting.exposure,
            intensity: state.env.skyIntensity !== undefined ? state.env.skyIntensity : 1.0
        });
    }

    // ---------------------------------------------------------------- 描边 pass
    // 选中一个物体后，在它外面套一圈冷色描边（反向外壳）。
    // 未来的"悬停预高亮"可以复用同一个 pass，只是换成更淡的颜色。
    const outline = new AP3.Render.Outline(gl, { widthPx: 2.4 });

    function drawOutlinePass(view, proj) {
        const selectedId = state.pick && state.pick.selectedId;
        if (!selectedId) return;
        const obj = scene.get(selectedId);
        if (!obj || !obj.visible) return;
        // 宽度 0 = 不画描边（面板里可以关掉）
        const w = state.pick.outlineWidth !== undefined ? state.pick.outlineWidth : outline.widthPx();
        if (w <= 0) return;
        outline.setWidthPx(w);
        if (state.pick.outlineColor) outline.setColor(state.pick.outlineColor);
        stats.drawCalls += outline.draw(obj, camera, view, proj);
    }

    // ---------------------------------------------------------------- 阴影贴图缓存
    // 场景是静态的（只有相机在动），两趟阴影 pass 没必要每帧重跑：
    // 把"参与投影的物体变换 + 灯位/灯向 + 贴图尺寸"拼成一个签名，签名没变就直接复用上一帧的贴图。
    let sunSig = "", lampSig = "";
    function shadowSignature(light, tag) {
        let s = tag;
        const objs = scene.objects;
        for (let i = 0; i < objs.length; i++) {
            const o = objs[i];
            if (!o.castShadow || !o.visible) continue;
            // 两个 pass 的投影集合可能不同（见 castShadowSun / castShadowPoint），签名里带上这两个标志
            s += "|" + o.id + ":" + o.model.join(",")
                + ":" + (o.castShadowSun !== false ? 1 : 0) + (o.castShadowPoint !== false ? 1 : 0);
        }
        if (light) {
            s += "|L:" + (light.type === 0 ? light.dir.join(",") : light.pos.join(","));
        }
        return s;
    }

    // ---------------------------------------------------------------- 一帧
    function frame(dt) {
        const t0 = performance.now();
        const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;

        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, w, h);
        gl.disable(gl.SCISSOR_TEST);

        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LEQUAL);
        gl.enable(gl.CULL_FACE);
        gl.cullFace(gl.BACK);
        gl.disable(gl.BLEND);

        // 阴影重绘计数在两趟 pass 之前归零（pass 内部命中缓存时不 +1）
        stats.shadowRedraws = 0;
        stats.pointRedraws = 0;

        camera.setAspect(w / h);
        camera.update(state.paused ? 0 : dt);
        scene.update();

        // ---- 第一遍：光源视角的深度图（必须在清屏之前做，它会自己换 FBO / viewport）----
        const sh = state.shadow || {};
        if (sh.enabled) {
            const sunLight = scene.lights.find(l => l.type === 0 && l.castShadow) || scene.lights.find(l => l.type === 0);
            if (sunLight) {
                const sig = shadowSignature(sunLight, "sun@" + shadowMap.getSize());
                if (sig !== sunSig) {
                    shadowMap.render(sunLight, scene);
                    sunSig = sig;
                    stats.shadowRedraws = (stats.shadowRedraws || 0) + 1;
                }
                stats.shadowCasters = shadowMap.info().casters || 0;
            }
        } else {
            // 关阴影时也要保证采样纹理与矩阵可用，避免 shader 里读到未初始化的 uniform
            shadowMap.info().matrix = null;
            stats.shadowCasters = 0;
            sunSig = "";      // 下次打开要重画
        }

        // ---- 第一遍（点光）：灯泡位置的 6 面立方体深度图（E2）----
        const ps = state.pointShadow || {};
        if (ps.enabled !== false) {
            const lamp = scene.lights.find(l => l.type === 1 && l.castShadow);
            if (lamp) {
                const sig = shadowSignature(lamp, "lamp@" + pointShadow.getSize());
                if (sig !== lampSig) {
                    pointShadow.render(lamp, scene);
                    lampSig = sig;
                    stats.pointRedraws = (stats.pointRedraws || 0) + 1;
                }
                stats.pointCasters = pointShadow.info().casters || 0;
            }
        } else {
            stats.pointCasters = 0;
            lampSig = "";
        }

        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, w, h);
        gl.disable(gl.SCISSOR_TEST);

        const bg = C.canvas.background;
        gl.clearColor(bg[0], bg[1], bg[2], 1.0);

        stats.drawCalls = 0;

        const cmp = (state.compare && state.compare !== "off") ? state.compare : null;

        if (!cmp) {
            gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
            const view = camera.viewMatrix();
            const proj = camera.projMatrix();
            drawSkyPass(view, proj);
            drawMainPass(view, proj);
            drawOutlinePass(view, proj);
        } else {
            // ---- E3：左右分屏并排对比，两个视口各用一组 scissor 裁剪 ----
            // blinnToon：左 Blinn-Phong（1），右 Toon（2）
            const models = cmp === "blinnToon" ? [1, 2] : [0, 1];
            const half = Math.floor(w / 2);

            for (let i = 0; i < 2; i++) {
                const x = i === 0 ? 0 : w - half;
                gl.enable(gl.SCISSOR_TEST);
                gl.scissor(x, 0, half, h);
                gl.viewport(x, 0, half, h);
                gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

                camera.setAspect(half / h);       // 每半屏各自一个宽高比，画面不变形
                const view = camera.viewMatrix();
                const proj = camera.projMatrix();
                drawSkyPass(view, proj);
                drawMainPass(view, proj, models[i]);
            }

            gl.disable(gl.SCISSOR_TEST);
            gl.viewport(0, 0, w, h);
            camera.setAspect(w / h);

            // 中缝：一条 2px 的亮线，让两边分开得更明确
            gl.enable(gl.SCISSOR_TEST);
            gl.scissor(half - 1, 0, 2, h);
            gl.viewport(0, 0, w, h);
            gl.disable(gl.DEPTH_TEST);
            gl.clearColor(0.42, 0.58, 0.86, 1.0);
            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.disable(gl.SCISSOR_TEST);
            gl.enable(gl.DEPTH_TEST);
            gl.clearColor(bg[0], bg[1], bg[2], 1.0);
        }

        // 可视化：深度图铺在左下角（V 键切换）
        if (sh.debug && sh.enabled && !cmp) {
            const si = shadowMap.info();
            stats.drawCalls += shadowDebug.draw(si.texture,
                { full: sh.fullScreen, dNear: si.dnear, dFar: si.dfar });
        }

        stats.triangles = scene.triangleCount();
        stats.frameMs = performance.now() - t0;
    }

    return {
        programs,
        stats,
        frame,
        shadowMap,
        shadowDebug,
        pointShadow,
        /** 供调试 / 后续 pass 复用的内部函数（阴影 pass 需要同一套光源打包） */
        applyFrameUniforms,
        texCtx
    };
};
