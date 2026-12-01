// shaders/pick.js — 颜色编码拾取用的极简着色器
// 顶点只做变换，片元直接把"物体编号"当颜色写出去。
// 拾取时读回鼠标位置那一个像素的颜色，反查编号就知道点到了谁 —— 不需要遍历三角形。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Render = AP3.Render || {};
AP3.Render.Shaders = AP3.Render.Shaders || {};

AP3.Render.Shaders.pick = (function () {

    const VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;

uniform mat4 uProj;
uniform mat4 uView;
uniform mat4 uModel;

void main() {
    gl_Position = uProj * uView * uModel * vec4(aPos, 1.0);
}
`;

    const FS = `#version 300 es
precision highp float;

uniform vec3 uPickColor;     // 该物体的唯一编码色（24 位装得下 1600 万个物体，足够）

out vec4 fragColor;

void main() {
    fragColor = vec4(uPickColor, 1.0);
}
`;

    return { vs: VS, fs: FS };
})();
