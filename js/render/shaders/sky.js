// shaders/sky.js — 天空背景（把 cubemap 直接画成背景）
//
// 用一个"覆盖全屏"的大三角形（3 个顶点代替 2 个三角形，少一次顶点处理），
// 片元里把 NDC 坐标反投影成世界方向，再用它去查 cubemap。
// 因为只要方向，透视投影的平移项不能参与，所以用逆矩阵反算远平面上的点再减相机位置。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Render = AP3.Render || {};
AP3.Render.Shaders = AP3.Render.Shaders || {};

AP3.Render.Shaders.sky = (function () {

    const VS = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;

out vec2 vNdc;

void main() {
    vNdc = aPos;
    gl_Position = vec4(aPos, 1.0, 1.0);   // z = 1 → 永远在最远处
}
`;

    const FS = `#version 300 es
precision highp float;

in vec2 vNdc;

uniform samplerCube uEnvMap;
uniform mat4 uInvViewProj;   // inverse(proj * view)
uniform vec3 uCamPos;
uniform float uExposure;
uniform float uSkyIntensity;

out vec4 fragColor;

void main() {
    // NDC 上的点反投影到远平面，减相机位置得到"从眼睛出发的方向"
    vec4 farPoint = uInvViewProj * vec4(vNdc, 1.0, 1.0);
    vec3 dir = normalize(farPoint.xyz / farPoint.w - uCamPos);

    vec3 col = texture(uEnvMap, dir).rgb * uSkyIntensity * uExposure;
    fragColor = vec4(col, 1.0);
}
`;

    return { vs: VS, fs: FS };
})();
