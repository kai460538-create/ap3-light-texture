// shaders/phong.js — 手写 Phong 光照着色器（教材 Ch6）+ 切线空间法线/凹凸贴图（选做 E1）
// 顶点着色器：坐标变换 + 传世界位置/法线/切线/TBN；光照在片元里逐像素算。
// 片元着色器：环境项 + 漫反射项 + 镜面项，三分量各自可关；
//             三种着色模型（Phong / Blinn-Phong / Toon）由 uShadingModel 分支切换；
//             表面法线可由"法线贴图"或"高度图求导（凹凸贴图）"扰动。
//
// 为什么需要 TBN：法线贴图里存的是**切线空间**的法线（相对表面朝向），
// 必须搭一组随表面走的基（切线 T / 副切线 B / 法线 N）才能还原到世界空间。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Render = AP3.Render || {};
AP3.Render.Shaders = AP3.Render.Shaders || {};

AP3.Render.Shaders.phong = (function () {

    const LIB = AP3.Render.ShaderLib;

    const VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUV;
layout(location = 3) in vec4 aTangent;

uniform mat4 uProj;
uniform mat4 uView;
uniform mat4 uModel;
uniform mat3 uNormalMat;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUV;
out vec3 vTangent;
out vec3 vBitangent;

void main() {
    vec4 world = uModel * vec4(aPos, 1.0);
    vWorldPos = world.xyz;

    // 法线用"逆转置矩阵"变换：非等比缩放下直接乘模型矩阵会让法线倾斜，光照出错
    vec3 N = normalize(uNormalMat * aNormal);
    vec3 T = mat3(uModel) * aTangent.xyz;
    T = normalize(T - N * dot(N, T));        // 去掉沿法线的分量，保证正交
    vNormal = N;
    vTangent = T;
    // aTangent.w 存手性 ±1：UV 的 v 方向与 cross(N,T) 是否同向
    vBitangent = normalize(cross(N, T) * aTangent.w);

    vUV = aUV;
    gl_Position = uProj * uView * world;
}
`;

    const FS = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUV;
in vec3 vTangent;
in vec3 vBitangent;

// ---- 相机 / 全局 ----
uniform vec3 uCamPos;
uniform float uExposure;

// ---- 材质（Phong 四参数）----
uniform vec3 uKa;          // 环境光反射系数
uniform vec3 uKd;          // 漫反射系数（同时充当"漫反射颜色"的乘子）
uniform vec3 uKs;          // 镜面反射系数
uniform float uShininess;  // 高光指数 n
uniform vec3 uEmissive;

// ---- 三分量开关（必做项：环境 / 漫反射 / 镜面 各一个勾选框）----
uniform bool uUseAmbient;
uniform bool uUseDiffuse;
uniform bool uUseSpecular;

// ---- 环境光（半球：上方天空色 / 下方地面反弹色）----
uniform vec3 uAmbientSky;
uniform vec3 uAmbientGround;
uniform float uAmbientIntensity;

// ---- 光源数组（方向光 / 点光 共用一套结构）----
uniform int uLightCount;
uniform int uLightType[MAX_LIGHTS];     // 0 = 方向光，1 = 点光
uniform vec3 uLightPos[MAX_LIGHTS];
uniform vec3 uLightDir[MAX_LIGHTS];
uniform vec4 uLightColor[MAX_LIGHTS];   // rgb = 颜色，a = 强度
uniform float uLightRange[MAX_LIGHTS];

// ---- 纹理 ----
uniform sampler2D uDiffuseTex;
uniform bool uHasDiffuseTex;
uniform vec2 uUVScale;

// ---- 表面细节（E1：法线贴图 / 凹凸贴图）----
uniform sampler2D uNormalTex;
uniform bool uHasNormalTex;
uniform sampler2D uBumpTex;
uniform bool uHasBumpTex;
uniform float uNormalStrength;
uniform int uNormalMode;    // 0 = 关闭，1 = 法线贴图，2 = 凹凸贴图（高度求导）

// ---- 环境贴图（cubemap 反射）----
uniform samplerCube uEnvMap;
uniform bool uHasEnvMap;
uniform float uReflectivity;   // 材质越"金属"越靠 1
uniform float uRoughness;      // 越大越模糊（转成 mip 层级近似预滤波）
uniform float uEnvIntensity;   // 单个材质的反射强度
uniform float uEnvGlobal;      // 全景总开关的强度（面板滑条）

// ---- 阴影（方向光阴影贴图）----
uniform bool uShadowEnabled;
uniform bool uReceiveShadow;       // 该物体是否接收阴影（地面/墙面 true，灯罩之类可关）
uniform sampler2D uShadowMap;      // 第一遍渲染出的深度图
uniform mat4 uShadowMatrix;        // 光源视角的 proj * view
uniform float uShadowBias;         // 深度偏移，压自阴影"痤疮"
uniform float uShadowNormalOffset; // 采样点沿法线外推，压斜面上的条纹
uniform vec2 uShadowTexel;         // 1/贴图尺寸
uniform float uShadowSoft;         // PCF 半径（0 = 单点采样，越大越软）

// ---- 点光阴影（E2：立方体深度图，6 面各渲染一次）----
uniform bool uPointShadowEnabled;
uniform sampler2D uPointShadowMap;   // 6 面并排的 2D 深度图集（不是 cubemap，见 point-shadow.js 说明）
uniform int uPointShadowLight;     // 哪一盏点光投影（下标），-1 = 没有
uniform float uPointShadowNear;
uniform float uPointShadowFar;
uniform float uPointShadowBias;

// ---- 其它 ----
uniform float uOpacity;
uniform int uShadingModel;   // 0 Phong / 1 Blinn-Phong / 2 Toon
uniform int uShadingOverride; // >=0 时覆盖材质自身的模型（E3 分屏并排对比用），-1 = 不覆盖
uniform int uToonSteps;

out vec4 fragColor;

${LIB.pointAttenuation}
${LIB.toonQuantize}

/**
 * 求该片元的着色法线。
 * 模式 1（法线贴图）：贴图 rgb 解码成切线空间法线，用 TBN 还原到世界空间；
 * 模式 2（凹凸贴图）：从高度图的左右/上下差分估出斜率，直接叠加到世界法线上。
 *   两者区别：法线贴图存的是"结果"，凹凸贴图存的是"高度"，后者省显存但要现算导数。
 */
vec3 surfaceNormal(vec2 uv) {
    vec3 N = normalize(vNormal);

    if (uNormalMode == 1 && uHasNormalTex) {
        vec3 nm = texture(uNormalTex, uv).xyz * 2.0 - 1.0;
        nm.xy *= uNormalStrength;
        return normalize(vTangent * nm.x + vBitangent * nm.y + N * nm.z);
    }

    if (uNormalMode == 2 && uHasBumpTex) {
        vec2 texel = 1.0 / vec2(textureSize(uBumpTex, 0));
        float hL = texture(uBumpTex, uv - vec2(texel.x, 0.0)).r;
        float hR = texture(uBumpTex, uv + vec2(texel.x, 0.0)).r;
        float hD = texture(uBumpTex, uv - vec2(0.0, texel.y)).r;
        float hU = texture(uBumpTex, uv + vec2(0.0, texel.y)).r;
        float dx = (hR - hL) * uNormalStrength * 6.0;
        float dy = (hU - hD) * uNormalStrength * 6.0;
        // 高度上升方向对应法线向反方向倾斜
        return normalize(N - vTangent * dx - vBitangent * dy);
    }

    return N;
}

/**
 * 方向光阴影：把世界坐标投到光源视角的裁剪空间，和深度图比较。
 * PCF 半径 uShadowSoft 分三档，档位决定采样数（0 → 1 点，1 → 3×3，2 → 5×5），
 * 这样"柔和度"低的时候不用为 25 次采样买单，地面这种占满屏幕的像素省得多。
 * 返回 1 = 完全受光，0 = 完全在阴影里。
 */
float directionalShadow(vec3 P, vec3 N) {
    vec3 sp = P + N * uShadowNormalOffset;
    vec4 lp = uShadowMatrix * vec4(sp, 1.0);
    vec3 ndc = lp.xyz / lp.w;
    vec2 uv = ndc.xy * 0.5 + 0.5;
    float z = ndc.z * 0.5 + 0.5 - uShadowBias;

    // 落在阴影贴图外（正交框没包住的地方）一律当作受光，避免出现一圈黑边
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || z > 1.0) return 1.0;

    float r = uShadowSoft;
    float sum = 0.0;
    float cnt = 0.0;

    if (r < 0.5) {
        // 硬阴影：单点比较
        return (z <= texture(uShadowMap, uv).r) ? 1.0 : 0.0;
    }

    for (int dy = -2; dy <= 2; dy++) {
        for (int dx = -2; dx <= 2; dx++) {
            if (abs(float(dx)) > r || abs(float(dy)) > r) continue;
            float stored = texture(uShadowMap, uv + vec2(float(dx), float(dy)) * uShadowTexel).r;
            sum += (z <= stored) ? 1.0 : 0.0;
            cnt += 1.0;
        }
    }
    return cnt > 0.0 ? sum / cnt : 1.0;
}

/**
 * 方向 → 立方图面号 + 面内 uv（左下为原点，与 point-shadow.js 渲染的 6 格一一对应）。
 * 面号顺序：0 +X、1 -X、2 +Y、3 -Y、4 +Z、5 -Z。
 * 注意 ±Y 面的 u 是**反的**：这两个面的相机 up 取 (0,0,∓1)，算出的右向量是 -X，
 * 而 ±X / ±Z 面的右向量分别是 -Z / +X。按 +X 写会把上下两面的投影左右镜像，
 * 地面正好全在 -Y 面里，镜像过去就是"灯罩影子投歪一块"。
 */
vec3 pointFaceUV(vec3 d) {
    float ax = abs(d.x), ay = abs(d.y), az = abs(d.z);
    float ma = max(max(ax, ay), az);
    float u, v, face;
    if (ax >= ma) {
        if (d.x > 0.0) { u = 0.5 - 0.5 * d.z / ax; v = 0.5 - 0.5 * d.y / ax; face = 0.0; }
        else           { u = 0.5 + 0.5 * d.z / ax; v = 0.5 - 0.5 * d.y / ax; face = 1.0; }
    } else if (ay >= ma) {
        if (d.y > 0.0) { u = 0.5 - 0.5 * d.x / ay; v = 0.5 - 0.5 * d.z / ay; face = 2.0; }
        else           { u = 0.5 - 0.5 * d.x / ay; v = 0.5 + 0.5 * d.z / ay; face = 3.0; }
    } else {
        if (d.z > 0.0) { u = 0.5 + 0.5 * d.x / az; v = 0.5 - 0.5 * d.y / az; face = 4.0; }
        else           { u = 0.5 - 0.5 * d.x / az; v = 0.5 - 0.5 * d.y / az; face = 5.0; }
    }
    return vec3(face, u, v);
}

/**
 * 点光阴影：6 面距离图（3 列 2 行排进一张 2D 图集）+ 手写比较。
 * 图集里直接存"到灯泡的距离 / 光照范围"，所以比较是纯数值比较，
 * 不需要反解透视深度、也不受面朝向影响。
 */
float pointShadowAt(vec3 P, vec3 N, vec3 lightPos) {
    vec3 sp = P + N * uShadowNormalOffset * 2.0;
    vec3 d = sp - lightPos;
    float dist = length(d);
    vec3 dir = d / max(dist, 1e-4);

    // 在方向空间上取一组切向偏移（圆锥采样）
    vec3 upRef = abs(dir.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
    vec3 t = normalize(cross(dir, upRef));
    vec3 b = cross(t, dir);
    float r = uPointShadowBias * 6.0;         // 偏移量跟 bias 同量级，避免过采样

    float biasN = uPointShadowBias / uPointShadowFar;   // 归一化距离上的偏移
    float sum = 0.0;
    for (int i = 0; i < 5; i++) {
        vec3 sdir = dir;
        if (i == 1) sdir = normalize(dir + t * r);
        else if (i == 2) sdir = normalize(dir - t * r);
        else if (i == 3) sdir = normalize(dir + b * r);
        else if (i == 4) sdir = normalize(dir - b * r);

        // 面号 + 面内坐标 → 图集坐标（3 列 2 行；边缘内缩防止跨格串味）
        vec3 fuv = pointFaceUV(sdir);
        float col = mod(floor(fuv.x), 3.0);
        float row = floor(floor(fuv.x) / 3.0);
        vec2 auv = vec2((col + clamp(fuv.y, 0.004, 0.996)) / 3.0,
                        (row + clamp(fuv.z, 0.004, 0.996)) / 2.0);
        float stored = texture(uPointShadowMap, auv).r;   // 归一化距离
        sum += (dist / uPointShadowFar - biasN <= stored) ? 1.0 : 0.0;
    }
    return sum / 5.0;
}

void main() {
    vec2 uv = vUV * uUVScale;
    vec3 V = normalize(uCamPos - vWorldPos);
    vec3 N = surfaceNormal(uv);
    // 双面材质（灯罩、玻璃球）关掉了背面剔除，背面片元的法线要翻过来，
    // 否则灯罩内壁会被当成外壁受光，看起来像一块平板。
    if (!gl_FrontFacing) N = -N;
    int model = uShadingOverride >= 0 ? uShadingOverride : uShadingModel;

    vec3 albedo = uHasDiffuseTex ? texture(uDiffuseTex, uv).rgb : vec3(1.0);

    // 环境项：用半球环境光（朝上的面偏天空色、朝下的面偏地面反弹色），
    // 比单一常数环境光更有体积感，且不需要额外光源。
    vec3 ambColor = mix(uAmbientGround, uAmbientSky, N.y * 0.5 + 0.5) * uAmbientIntensity;
    vec3 ambient = uUseAmbient ? (uKa * albedo * ambColor) : vec3(0.0);

    vec3 diffuseSum = vec3(0.0);
    vec3 specSum = vec3(0.0);

    for (int i = 0; i < MAX_LIGHTS; i++) {
        if (i >= uLightCount) break;

        vec3 L;
        float atten = 1.0;
        if (uLightType[i] == 0) {
            L = normalize(-uLightDir[i]);          // 方向光的 dir 是"光传播方向"，L 要取反
        } else {
            vec3 d = uLightPos[i] - vWorldPos;
            float dist = length(d);
            L = d / max(dist, 1e-4);
            atten = pointAttenuation(dist, uLightRange[i]);
        }

        vec3 radiance = uLightColor[i].rgb * uLightColor[i].a * atten;

        // 阴影只对第一盏方向光生效；点光走立方体深度图那一套
        float shadow = 1.0;
        if (uShadowEnabled && uReceiveShadow && i == 0 && uLightType[i] == 0) {
            shadow = directionalShadow(vWorldPos, N);
        }
        if (uPointShadowEnabled && uReceiveShadow && uLightType[i] == 1 && i == uPointShadowLight) {
            float psf = pointShadowAt(vWorldPos, N, uLightPos[i]);
            shadow *= psf;
        }
        radiance *= shadow;

        float ndl = max(dot(N, L), 0.0);

        if (model == 2) {
            // ---- 卡通着色：把 N·L 量化成 uToonSteps 级；高光用硬阈值，不做渐变 ----
            float q = toonQuantize(ndl, float(uToonSteps));
            diffuseSum += albedo * q * radiance;
            vec3 R = reflect(-L, N);
            float hard = step(0.72, pow(max(dot(R, V), 0.0), max(uShininess, 1.0)));
            specSum += hard * radiance;
        } else {
            diffuseSum += albedo * ndl * radiance;
            if (ndl > 0.0) {
                float spec;
                if (model == 1) {
                    // ---- Blinn-Phong：用半程向量 H = normalize(L + V)，高光更宽更亮 ----
                    vec3 H = normalize(L + V);
                    spec = pow(max(dot(N, H), 0.0), uShininess);
                } else {
                    // ---- 经典 Phong：R = reflect(-L, N) ----
                    vec3 R = reflect(-L, N);
                    spec = pow(max(dot(R, V), 0.0), uShininess);
                }
                specSum += spec * radiance;
            }
        }
    }

    vec3 diffuse = uUseDiffuse ? (uKd * diffuseSum) : vec3(0.0);
    vec3 specular = uUseSpecular ? (uKs * specSum) : vec3(0.0);

    vec3 color = ambient + diffuse + specular + uEmissive;

    // 环境反射（cubemap）：沿反射方向查一次立方图，镜面球/金环/地面因此能"照出"展厅。
    // 权重 = 材质反射率 × 材质强度 × 全局强度 × 菲涅尔项，菲涅尔项让掠射角更亮（更像金属）。
    if (uHasEnvMap) {
        vec3 R = reflect(-V, N);
        float NoV = clamp(dot(N, V), 0.0, 1.0);
        float fres = pow(1.0 - NoV, 5.0);
        // 粗糙度映射到 mip 层级：0 → 清晰镜像，1 → 最模糊（cubemap 已在加载时生成 mipmap）
        vec3 envCol = textureLod(uEnvMap, R, uRoughness * 4.0).rgb;
        float envW = uReflectivity * uEnvIntensity * uEnvGlobal * (0.55 + 0.45 * fres);
        color += uUseSpecular ? envCol * envW : vec3(0.0);
    }

    color *= uExposure;

    fragColor = vec4(color, uOpacity);
}
`;

    return { vs: VS, fs: FS };
})();
