// shaders/common.js — 共享 GLSL 片段
// 主着色器 / 阴影 pass / 拾取 pass / 描边 pass 会复用同一批函数，
// 避免"改了一处公式，另一个 pass 忘了同步"。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Render = AP3.Render || {};
AP3.Render.ShaderLib = AP3.Render.ShaderLib || {};

AP3.Render.ShaderLib = {

    /**
     * 点光源衰减：反平方衰减 1/(1+t²)，再乘一个 1-t⁴ 的平滑截断，
     * 让光在 range 处自然收到 0（否则远处会出现一刀切的光斑边界）。
     */
    pointAttenuation: `
float pointAttenuation(float dist, float range) {
    float t = dist / max(range, 1e-4);
    float a = 1.0 / (1.0 + t * t);
    a *= clamp(1.0 - pow(t, 4.0), 0.0, 1.0);
    return a;
}
`,

    /** 阶梯量化：卡通着色用。 */
    toonQuantize: `
float toonQuantize(float v, float steps) {
    steps = max(steps, 2.0);
    return floor(v * steps + 0.5) / steps;
}
`,

    /** Reinhard 色调映射（可选）：把 >1 的高光压回显示范围，避免纯白糊成一片。 */
    tonemap: `
vec3 tonemapReinhard(vec3 c) {
    return c / (c + vec3(1.0));
}
`,

    /** 法线贴图还原到世界空间：TBN 基（P4 启用）。 */
    tbn: `
vec3 normalFromMap(vec3 nMap, vec3 N, vec3 T, vec3 B, float strength) {
    vec3 n = vec3(nMap.xy * 2.0 - 1.0, nMap.z * 2.0 - 1.0);
    n.xy *= strength;
    return normalize(n.x * T + n.y * B + n.z * N);
}
`
};
