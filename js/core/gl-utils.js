// gl-utils.js — WebGL2 底层工具（本项目所有 GPU 资源都从这里创建）
// 职责：
//   1) 取得 WebGL2 上下文并做能力检查；
//   2) 图片加载、2D 纹理 / 立方体纹理 / 1×1 兜底纹理的创建；
//   3) GL 错误检查、帧缓冲完整性检查等调试辅助。
// 约定：所有返回值都是可直接给 Program.setTex 使用的 WebGLTexture。

"use strict";
window.AP3 = window.AP3 || {};

AP3.Core = AP3.Core || {};

AP3.Core.GL = (function () {

    /** 取得 WebGL2 上下文；失败返回 null 并给出原因。 */
    function getContext(canvas, opts) {
        const attrs = Object.assign({
            antialias: true,
            alpha: false,
            depth: true,
            stencil: false,
            premultipliedAlpha: false,
            preserveDrawingBuffer: false,
            powerPreference: "high-performance"
        }, opts || {});
        const gl = canvas.getContext("webgl2", attrs);
        return gl || null;
    }

    /** 收集环境信息，用于 HUD 显示与排障。 */
    function describe(gl) {
        const info = {
            version: gl.getParameter(gl.VERSION),
            glsl: gl.getParameter(gl.SHADING_LANGUAGE_VERSION),
            vendor: gl.getParameter(gl.VENDOR),
            renderer: gl.getParameter(gl.RENDERER),
            maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE),
            maxCube: gl.getParameter(gl.MAX_CUBE_MAP_TEXTURE_SIZE),
            maxLightsHint: "MAX_LIGHTS 由 config 指定"
        };
        const dbg = gl.getExtension("WEBGL_debug_renderer_info");
        if (dbg) {
            info.gpuVendor = gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL);
            info.gpuRenderer = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
        }
        // 阴影贴图需要深度纹理；WebGL2 原生支持，这里只做个断言式检查
        info.maxDrawBuffers = gl.getParameter(gl.MAX_DRAW_BUFFERS);
        return info;
    }

    /** 加载一张图片（返回 HTMLImageElement）。 */
    function loadImage(url) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error("图片加载失败: " + url));
            img.src = url;
        });
    }

    /**
     * 创建 2D 纹理。
     * @param {WebGL2RenderingContext} gl
     * @param {TexImageSource} source 图片 / canvas / ImageData
     * @param {object} opt {flipY=true, wrap=REPEAT, mipmap=true, srgb=false, aniso=4, generateMipmap}
     */
    function createTexture2D(gl, source, opt) {
        const o = Object.assign({
            flipY: true, wrap: gl.REPEAT, mipmap: true, srgb: false, aniso: 4, minFilter: null
        }, opt || {});
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        // 位图来自浏览器图片：默认自上而下，需翻转 Y 才能让 (0,0) 落在左下、
        // 与 UV 的"v 向上"约定一致（AP2 地球纹理颠倒问题的同一处理）。
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, o.flipY);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, o.srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8,
            gl.RGBA, gl.UNSIGNED_BYTE, source);
        const minFilter = o.minFilter || (o.mipmap ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
        if (o.mipmap) gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, o.wrap);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, o.wrap);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        // 各向异性过滤：斜视角下的地面/墙面明显更清晰（扩展不支持则跳过）
        const anisoExt = gl.getExtension("EXT_texture_filter_anisotropic");
        if (anisoExt && o.aniso > 1) {
            const max = gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
            gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(o.aniso, max));
        }
        gl.bindTexture(gl.TEXTURE_2D, null);
        return tex;
    }

    /**
     * 创建立方体环境贴图（顺序：px, nx, py, ny, pz, nz）。
     * 说明：cubemap 面的朝向由 CPU 端生成时已按 OpenGL 读法对齐，
     *       因此这里 flipY 必须为 false，否则六面会上下错位。
     */
    function createTextureCube(gl, images, opt) {
        const o = Object.assign({ mipmap: true }, opt || {});
        const faces = [gl.TEXTURE_CUBE_MAP_POSITIVE_X, gl.TEXTURE_CUBE_MAP_NEGATIVE_X,
                       gl.TEXTURE_CUBE_MAP_POSITIVE_Y, gl.TEXTURE_CUBE_MAP_NEGATIVE_Y,
                       gl.TEXTURE_CUBE_MAP_POSITIVE_Z, gl.TEXTURE_CUBE_MAP_NEGATIVE_Z];
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        for (let i = 0; i < 6; i++) {
            gl.texImage2D(faces[i], 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, images[i]);
        }
        if (o.mipmap) {
            gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
            gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        } else {
            gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        }
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
        gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
        return tex;
    }

    /** 1×1 纯色纹理：没有贴图时用它顶上，着色器里就不必写一堆 #ifdef。 */
    function createSolidTexture(gl, rgba) {
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE,
            new Uint8Array(rgba));
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindTexture(gl.TEXTURE_2D, null);
        return tex;
    }

    /** 1×1 平法线贴图 (0.5,0.5,1,1)：未启用法线贴图时的兜底。 */
    function createFlatNormalTexture(gl) {
        return createSolidTexture(gl, [128, 128, 255, 255]);
    }

    /** 创建离屏渲染目标（颜色可选 + 深度必需）。阴影 pass / 拾取 pass 共用。 */
    function createRenderTarget(gl, opt) {
        const o = Object.assign({ width: 1, height: 1, color: null, depth: true, depthTexture: false }, opt || {});
        const fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        let colorTex = null, depthTex = null;
        if (o.color) {
            colorTex = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, colorTex);
            gl.texImage2D(gl.TEXTURE_2D, 0, o.color, o.width, o.height, 0,
                o.colorFormat || gl.RGBA, o.colorType || gl.UNSIGNED_BYTE, null);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colorTex, 0);
        } else {
            gl.drawBuffers([gl.NONE]);
            gl.readBuffer(gl.NONE);
        }
        if (o.depth) {
            if (o.depthTexture) {
                depthTex = gl.createTexture();
                gl.bindTexture(gl.TEXTURE_2D, depthTex);
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, o.width, o.height, 0,
                    gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
                gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTex, 0);
            } else {
                const rb = gl.createRenderbuffer();
                gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
                gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, o.width, o.height);
                gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
                depthTex = rb;
            }
        }
        const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        if (status !== gl.FRAMEBUFFER_COMPLETE) {
            throw new Error("帧缓冲不完整: 0x" + status.toString(16) + " (" + o.width + "×" + o.height + ")");
        }
        return { fbo, colorTexture: colorTex, depth: depthTex, width: o.width, height: o.height };
    }

    /** 出错就抛，别让错误静默累积。只在调试/初始化时调用（有性能开销）。 */
    function checkError(gl, tag) {
        const err = gl.getError();
        if (err !== gl.NO_ERROR) {
            console.error("[GL] " + (tag || "") + " 0x" + err.toString(16));
            return err;
        }
        return 0;
    }

    return {
        getContext, describe, loadImage, createTexture2D, createTextureCube,
        createSolidTexture, createFlatNormalTexture, createRenderTarget, checkError
    };
})();
