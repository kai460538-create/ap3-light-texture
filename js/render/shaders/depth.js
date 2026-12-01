// shaders/depth.js — 阴影 pass 专用的"只写深度"着色器
//
// 阴影 pass 不关心颜色，只关心每个片元离光源有多远，所以顶点着色器只做变换，
// 片元着色器什么都不输出（帧缓冲也没挂颜色附件，见 shadow-map.js 的 createRenderTarget）。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Render = AP3.Render || {};
AP3.Render.Shaders = AP3.Render.Shaders || {};

AP3.Render.Shaders.depth = (function () {

    const VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;

uniform mat4 uVP;       // 光源视角的 proj * view（所有物体共用）
uniform mat4 uModel;

void main() {
    gl_Position = uVP * uModel * vec4(aPos, 1.0);
}
`;

    const FS = `#version 300 es
precision highp float;

void main() {
    // 无颜色输出：深度由光栅化自动写入深度附件
}
`;

    return { vs: VS, fs: FS };
})();
