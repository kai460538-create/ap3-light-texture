// initShaders.js — 教材 Common/initShaders.js 的自实现精简版
// 功能：从 <script type="x-shader/x-vertex"> / x-shader/x-fragment 标签中读取着色器源码，
//       编译、链接为可用的着色器程序。支持 WebGL2（GLSL 300 es）。

"use strict";

function getShader(gl, scriptId, type) {
    const src = document.getElementById(scriptId).textContent.trim();
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(shader);
        console.error("着色器编译失败 [" + scriptId + "]:\n" + log);
        throw new Error("Shader compile error: " + scriptId);
    }
    return shader;
}

function initShaders(gl, vShaderId, fShaderId) {
    const vs = getShader(gl, vShaderId, gl.VERTEX_SHADER);
    const fs = getShader(gl, fShaderId, gl.FRAGMENT_SHADER);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        const log = gl.getProgramInfoLog(prog);
        console.error("着色器链接失败:\n" + log);
        throw new Error("Program link error");
    }
    return prog;
}

// 兼容教材旧版用法：initShaders(gl, vShaderId, fShaderId)

// ------------------------------------------------------------
// AP3 扩展：直接用源码字符串编译（本项目着色器以 JS 字符串模板组织，
// 便于主 pass / 阴影 pass / 拾取 pass 之间复用共享 GLSL 片段）。
// 与教材版行为一致，仅把"取 <script> 内容"换成"取参数"。
// ------------------------------------------------------------
function compileFromSrc(gl, src, type, tag) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(shader) || "";
        // 把错误行号打印出来，方便定位；行号从 1 开始
        const lines = src.split("\n");
        const withNumbers = lines.map((l, i) => String(i + 1).padStart(4) + " | " + l).join("\n");
        console.error("着色器编译失败 [" + (tag || "?") + "]:\n" + log + "\n" + withNumbers);
        throw new Error("Shader compile error [" + (tag || "?") + "]: " + log);
    }
    return shader;
}

function initShadersFromSrc(gl, vsSrc, fsSrc, tag) {
    const vs = compileFromSrc(gl, vsSrc, gl.VERTEX_SHADER, tag + ":vs");
    const fs = compileFromSrc(gl, fsSrc, gl.FRAGMENT_SHADER, tag + ":fs");
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    // 链接后可安全释放着色器对象
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        const log = gl.getProgramInfoLog(prog);
        console.error("着色器链接失败 [" + (tag || "?") + "]:\n" + log);
        throw new Error("Program link error [" + (tag || "?") + "]: " + log);
    }
    return prog;
}
