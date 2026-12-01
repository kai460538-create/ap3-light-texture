// shaders/shadow-debug.js — 阴影深度图可视化（画在屏幕左下角的方框里）
//
// 正交投影的深度在视图空间 z 上是线性的，所以直接按 [near, far] 归一化就能看出
// 越远越亮 / 越近越暗的层次；再用一条冷暖渐变把它调成"像样"的伪彩色。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Render = AP3.Render || {};
AP3.Render.Shaders = AP3.Render.Shaders || {};

AP3.Render.Shaders.shadowDebug = (function () {

    const VS = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;   // [-1,1]² 的四边形

uniform vec2 uCenter;   // 方框中心（NDC）
uniform vec2 uScale;    // 方框半宽半高（NDC）

out vec2 vUV;

void main() {
    vUV = aPos * 0.5 + 0.5;
    gl_Position = vec4(uCenter + aPos * uScale, 0.0, 1.0);
}
`;

    const FS = `#version 300 es
precision highp float;

in vec2 vUV;

uniform sampler2D uShadowMap;
uniform float uDNear;   // 归一化深度的显示下界
uniform float uDFar;    // 归一化深度的显示上界

out vec4 fragColor;

// 冷 → 暖的伪彩色：近处深蓝，远处暖白，阴影图里的墙/地面/物体轮廓就都能看出层次
vec3 ramp(float t) {
    vec3 c0 = vec3(0.06, 0.10, 0.28);
    vec3 c1 = vec3(0.16, 0.52, 0.72);
    vec3 c2 = vec3(1.00, 0.86, 0.58);
    if (t < 0.5) return mix(c0, c1, t * 2.0);
    return mix(c1, c2, (t - 0.5) * 2.0);
}

void main() {
    float d = texture(uShadowMap, vUV).r;
    float t = clamp((d - uDNear) / max(uDFar - uDNear, 1e-4), 0.0, 1.0);
    fragColor = vec4(ramp(t), 1.0);
}
`;

    return { vs: VS, fs: FS };
})();
