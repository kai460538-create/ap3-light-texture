// program.js — 着色器程序封装
// 目的：把"找 uniform 位置 + 按类型调用 gl.uniform*"这类样板代码收进一处，
//       上层只写 p.setVec3('uKd', [1,1,1])，找不到的 uniform 自动跳过
//       （GLSL 编译器会剔除未使用的 uniform，跳过是正常的，不是错误）。
// 约定：attribute 位置固定为 0=Pos 1=Normal 2=UV 3=Tangent（见 core/mesh.js），
//       因此一个 VAO 可以被主 pass / 阴影 pass / 拾取 pass 共用。

"use strict";
window.AP3 = window.AP3 || {};

AP3.Core.Program = (function () {

    const TYPE_NAMES = {};

    function typeName(gl, t) {
        if (!TYPE_NAMES.length) {
            TYPE_NAMES[gl.FLOAT] = "float";
            TYPE_NAMES[gl.FLOAT_VEC2] = "vec2";
            TYPE_NAMES[gl.FLOAT_VEC3] = "vec3";
            TYPE_NAMES[gl.FLOAT_VEC4] = "vec4";
            TYPE_NAMES[gl.INT] = "int";
            TYPE_NAMES[gl.BOOL] = "bool";
            TYPE_NAMES[gl.FLOAT_MAT3] = "mat3";
            TYPE_NAMES[gl.FLOAT_MAT4] = "mat4";
            TYPE_NAMES[gl.SAMPLER_2D] = "sampler2D";
            TYPE_NAMES[gl.SAMPLER_CUBE] = "samplerCube";
        }
        return TYPE_NAMES[t] || ("0x" + t.toString(16));
    }

    /** 在 #version 行之后插入 #define（GLSL 要求 #version 必须第一行）。 */
    function injectDefines(src, defines) {
        if (!defines || !Object.keys(defines).length) return src;
        const lines = src.split("\n");
        let at = 0;
        while (at < lines.length && !lines[at].trim()) at++;
        if (lines[at] && lines[at].trim().startsWith("#version")) at++;
        const defs = Object.keys(defines).map(k => `#define ${k} ${defines[k]}`);
        lines.splice(at, 0, ...defs, "");
        return lines.join("\n");
    }

    function Program(gl, vsSrc, fsSrc, opt) {
        const o = opt || {};
        const tag = o.tag || "program";
        const src = {
            vs: injectDefines(vsSrc, o.defines),
            fs: injectDefines(fsSrc, o.defines)
        };
        const prog = initShadersFromSrc(gl, src.vs, src.fs, tag);

        // ---- 反射：一次性拿到全部 active uniform / attribute ----
        const uniforms = {}, attribs = {};
        const nU = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
        for (let i = 0; i < nU; i++) {
            const info = gl.getActiveUniform(prog, i);
            if (!info) continue;
            const base = info.name.replace(/\[0\]$/, "");
            uniforms[base] = {
                loc: gl.getUniformLocation(prog, info.name), // 数组取 [0] 位置，可整组上传
                size: info.size,
                type: info.type,
                typeName: typeName(gl, info.type)
            };
        }
        const nA = gl.getProgramParameter(prog, gl.ACTIVE_ATTRIBUTES);
        for (let i = 0; i < nA; i++) {
            const info = gl.getActiveAttrib(prog, i);
            if (!info) continue;
            attribs[info.name] = gl.getAttribLocation(prog, info.name);
        }

        const api = {
            tag,
            program: prog,
            uniforms,
            attribs,
            use() { gl.useProgram(prog); return api; },
            loc(name) { const e = uniforms[name]; return e ? e.loc : null; },
            has(name) { return !!uniforms[name]; }
        };

        // ---- 类型化 setter：位置为空则静默跳过 ----
        const L = api.loc;
        api.setFloat = (n, v) => { const l = L(n); if (l !== null) gl.uniform1f(l, v); return api; };
        api.setInt = (n, v) => { const l = L(n); if (l !== null) gl.uniform1i(l, v); return api; };
        api.setBool = (n, v) => { const l = L(n); if (l !== null) gl.uniform1i(l, v ? 1 : 0); return api; };
        api.setVec2 = (n, a) => { const l = L(n); if (l !== null) gl.uniform2fv(l, a); return api; };
        api.setVec3 = (n, a) => { const l = L(n); if (l !== null) gl.uniform3fv(l, a); return api; };
        api.setVec4 = (n, a) => { const l = L(n); if (l !== null) gl.uniform4fv(l, a); return api; };
        api.setMat3 = (n, m) => { const l = L(n); if (l !== null) gl.uniformMatrix3fv(l, false, m); return api; };
        api.setMat4 = (n, m) => { const l = L(n); if (l !== null) gl.uniformMatrix4fv(l, false, m); return api; };
        // 数组整组上传（光源数组每帧一次，避免逐元素调用）
        api.setFloatArray = (n, a) => { const l = L(n); if (l !== null) gl.uniform1fv(l, a); return api; };
        api.setIntArray = (n, a) => { const l = L(n); if (l !== null) gl.uniform1iv(l, a); return api; };
        api.setVec3Array = (n, a) => { const l = L(n); if (l !== null) gl.uniform3fv(l, a); return api; };
        api.setVec4Array = (n, a) => { const l = L(n); if (l !== null) gl.uniform4fv(l, a); return api; };
        api.setMat4Array = (n, a) => { const l = L(n); if (l !== null) gl.uniformMatrix4fv(l, false, a); return api; };

        /** 绑定纹理到指定纹理单元。target 默认 TEXTURE_2D。 */
        api.setTex = (n, unit, texture, target) => {
            const l = L(n);
            if (l === null) return api;
            gl.activeTexture(gl.TEXTURE0 + unit);
            gl.bindTexture(target || gl.TEXTURE_2D, texture);
            gl.uniform1i(l, unit);
            return api;
        };

        api.dispose = () => gl.deleteProgram(prog);

        return api;
    }

    return Program;
})();
