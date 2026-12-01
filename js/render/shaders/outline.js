// shaders/outline.js — 反向外壳描边（inverted hull outline）
//
// 做法：只画被选物体的**背面**（cull FRONT），并沿法线把顶点往外顶一点。
// 由于背面本来会被物体自己的正面挡住，实际只在轮廓外面露出一圈 → 得到一条干净的描边。
// 关键细节：顶点的外扩量在"屏幕像素"上恒定，否则距离一拉远描边就细到看不见。
// 因此这里先把顶点投到裁剪空间，再在 NDC 里按像素偏移（乘上 clip.w 抵消透视除法）。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Render = AP3.Render || {};
AP3.Render.Shaders = AP3.Render.Shaders || {};

AP3.Render.Shaders.outline = (function () {

    const VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;

uniform mat4 uProj;
uniform mat4 uView;
uniform mat4 uModel;
uniform mat3 uNormalMat;
uniform vec2 uViewportSize;   // 绘制缓冲像素尺寸（用于把描边宽度换算成像素）
uniform float uOutlinePx;     // 描边宽度（像素）

void main() {
    vec4 clipPos = uProj * uView * uModel * vec4(aPos, 1.0);
    vec3 nWorld = normalize(uNormalMat * aNormal);
    vec4 nClip = uProj * uView * vec4(nWorld, 0.0);
    vec2 nDir = normalize(nClip.xy + vec2(1e-6));

    // 2.0 / viewport 把一个像素折成 NDC 单位；乘 clip.w 抵消投影除法
    clipPos.xy += nDir * (uOutlinePx * 2.0 / uViewportSize) * clipPos.w;
    gl_Position = clipPos;
}
`;

    const FS = `#version 300 es
precision highp float;

uniform vec4 uOutlineColor;

out vec4 fragColor;

void main() {
    fragColor = uOutlineColor;
}
`;

    return { vs: VS, fs: FS };
})();
