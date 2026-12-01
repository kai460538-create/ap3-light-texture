// shaders/point-depth.js — 点光阴影第一遍（写"距离"，不写深度）
//
// 深度贴图只能存 z（沿面轴的距离），采样时还要按面轴余弦折算，容易在多面拼接处
// 出错；这里直接写"到灯泡的距离 d"，主 pass 里拿同一个 d 比较即可，逻辑与面朝向无关。
// 颜色目标用 RGBA16F（不支持则退 RGBA8），距离按 uFar 归一化。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Render = AP3.Render || {};
AP3.Render.Shaders = AP3.Render.Shaders || {};

AP3.Render.Shaders.pointDepth = (function () {

    const VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;

uniform mat4 uVP;
uniform mat4 uModel;

out vec3 vWorld;

void main() {
    vec4 wp = uModel * vec4(aPos, 1.0);
    vWorld = wp.xyz;
    gl_Position = uVP * wp;
}
`;

    const FS = `#version 300 es
precision highp float;

uniform vec3 uLightPos;
uniform float uFar;

in vec3 vWorld;
out vec4 fragColor;

void main() {
    // 归一化距离：0 = 灯的位置，1 = 光照范围边界
    fragColor = vec4(length(vWorld - uLightPos) / uFar, 0.0, 0.0, 1.0);
}
`;

    return { vs: VS, fs: FS };
})();
