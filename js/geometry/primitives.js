// primitives.js — 基本体几何生成（纯 CPU，返回 {positions, normals, uvs, tangents, indices}）
// 约定：
//   * 所有基本体以原点为中心、尺寸参数直接给实际尺寸（不做"单位化"），
//     这样物体变换里只需要写位置/旋转，不必再叠一次缩放；
//   * 三角形一律 CCW（从外部看逆时针），法线指向外部；
//   * UV 的 v 方向与纹理"图片上方 = v 增"的约定一致（配合 UNPACK_FLIP_Y_WEBGL=true）。
// 新增几何：写一个返回同结构 spec 的函数，再在 registry 里注册即可。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Geo = AP3.Geo || {};

(function () {

    function spec(name, positions, normals, uvs, indices) {
        const s = {
            name,
            positions: new Float32Array(positions),
            normals: new Float32Array(normals),
            uvs: new Float32Array(uvs),
            indices: new Uint32Array(indices)
        };
        return s;
    }

    /** 把 4 个角点组成一个四边形（两个三角形），并写入 UV。 */
    function pushQuad(P, N, UV, I, corners, normal, uvCorners) {
        const base = P.length / 3;
        corners.forEach((c, i) => {
            P.push(c[0], c[1], c[2]);
            N.push(normal[0], normal[1], normal[2]);
            UV.push(uvCorners[i][0], uvCorners[i][1]);
        });
        I.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }

    // ------------------------------------------------------------------ 平面
    /** 位于 XZ 平面、法线 +Y 的矩形。width 沿 X，depth 沿 Z。 */
    function plane(width, depth, opt) {
        const o = opt || {};
        const uvScale = o.uvScale || 1;
        const sx = Math.max(1, o.segX || 1);
        const sz = Math.max(1, o.segZ || 1);
        const P = [], N = [], UV = [], I = [];

        for (let j = 0; j <= sz; j++) {
            for (let i = 0; i <= sx; i++) {
                const u = i / sx, v = j / sz;
                P.push(-width / 2 + u * width, 0, -depth / 2 + v * depth);
                N.push(0, 1, 0);
                UV.push(u * uvScale, v * uvScale);
            }
        }
        const row = sx + 1;
        for (let j = 0; j < sz; j++) {
            for (let i = 0; i < sx; i++) {
                const a = j * row + i, b = a + 1, c = a + row + 1, d = a + row;
                // a(i,j) c(i+1,j+1) b(i+1,j) / a d c —— 从 +Y 看为 CCW
                I.push(a, c, b, a, d, c);
            }
        }
        return spec(o.name || "plane", P, N, UV, I);
    }

    // ------------------------------------------------------------------ 立方体
    /**
     * 每个面 4 个独立顶点（24 顶点）：面与面不共享 UV，
     * 因此贴图在棱边处不会"串色"，UV 展开就是标准立方体展开网（见 README 图）。
     */
    function box(w, h, d, opt) {
        const o = opt || {};
        const uvScale = o.uvScale || 1;
        const w2 = w / 2, h2 = h / 2, d2 = d / 2;
        const P = [], N = [], UV = [], I = [];
        const uv01 = [[0, 0], [1, 0], [1, 1], [0, 1]].map(p => [p[0] * uvScale, p[1] * uvScale]);

        // +Z 前
        pushQuad(P, N, UV, I,
            [[-w2, -h2, d2], [w2, -h2, d2], [w2, h2, d2], [-w2, h2, d2]], [0, 0, 1], uv01);
        // -Z 后
        pushQuad(P, N, UV, I,
            [[w2, -h2, -d2], [-w2, -h2, -d2], [-w2, h2, -d2], [w2, h2, -d2]], [0, 0, -1], uv01);
        // +X 右
        pushQuad(P, N, UV, I,
            [[w2, -h2, d2], [w2, -h2, -d2], [w2, h2, -d2], [w2, h2, d2]], [1, 0, 0], uv01);
        // -X 左
        pushQuad(P, N, UV, I,
            [[-w2, -h2, -d2], [-w2, -h2, d2], [-w2, h2, d2], [-w2, h2, -d2]], [-1, 0, 0], uv01);
        // +Y 上
        pushQuad(P, N, UV, I,
            [[-w2, h2, d2], [w2, h2, d2], [w2, h2, -d2], [-w2, h2, -d2]], [0, 1, 0], uv01);
        // -Y 下
        pushQuad(P, N, UV, I,
            [[-w2, -h2, -d2], [w2, -h2, -d2], [w2, -h2, d2], [-w2, -h2, d2]], [0, -1, 0], uv01);

        return spec(o.name || "box", P, N, UV, I);
    }

    // ------------------------------------------------------------------ 球
    /** 经纬球：u = 经度（0→1 绕一圈），v = 纬度（0 在南极，1 在北极）。 */
    function sphere(r, opt) {
        const o = opt || {};
        const segU = o.segU || 64;
        const segV = o.segV || 32;
        const P = [], N = [], UV = [], I = [];
        const row = segU + 1;

        for (let j = 0; j <= segV; j++) {
            const v = j / segV;
            const theta = (1 - v) * Math.PI;        // v=0 → π（南极）
            const sy = Math.cos(theta), sr = Math.sin(theta);
            for (let i = 0; i <= segU; i++) {
                const u = i / segU;
                const phi = u * Math.PI * 2;
                const nx = sr * Math.cos(phi), ny = sy, nz = sr * Math.sin(phi);
                P.push(nx * r, ny * r, nz * r);
                N.push(nx, ny, nz);
                UV.push(u, v);
            }
        }
        for (let j = 0; j < segV; j++) {
            for (let i = 0; i < segU; i++) {
                const a = j * row + i, b = a + 1, c = a + row + 1, d = a + row;
                // 从球外看 CCW：a → c → b，再 a → d → c
                I.push(a, c, b, a, d, c);
            }
        }
        return spec(o.name || "sphere", P, N, UV, I);
    }

    // ------------------------------------------------------------------ 圆环
    /** 手镯形：u 绕主轴 (XZ 平面)，v 绕管截面。 */
    function torus(R, r, opt) {
        const o = opt || {};
        const segU = o.segU || 96;
        const segV = o.segV || 32;
        const P = [], N = [], UV = [], I = [];
        const row = segV + 1;

        for (let i = 0; i <= segU; i++) {
            const u = i / segU;
            const phi = u * Math.PI * 2;
            const cp = Math.cos(phi), sp = Math.sin(phi);
            for (let j = 0; j <= segV; j++) {
                const v = j / segV;
                const theta = v * Math.PI * 2;
                const ct = Math.cos(theta), st = Math.sin(theta);
                P.push((R + r * ct) * cp, r * st, (R + r * ct) * sp);
                N.push(ct * cp, st, ct * sp);
                UV.push(u, v);
            }
        }
        for (let i = 0; i < segU; i++) {
            for (let j = 0; j < segV; j++) {
                const a = i * row + j, b = a + 1, c = (i + 1) * row + j + 1, d = (i + 1) * row + j;
                I.push(a, b, c, a, c, d);
            }
        }
        return spec(o.name || "torus", P, N, UV, I);
    }

    // ------------------------------------------------------------------ 圆柱
    /** 沿 Y 轴的圆柱，含上下端盖；u 绕圈，v 沿高度。 */
    function cylinder(r, h, opt) {
        const o = opt || {};
        const seg = o.seg || 64;
        const caps = o.caps !== false;
        const P = [], N = [], UV = [], I = [];
        const h2 = h / 2;

        // 侧面：两圈顶点，接缝处重复一份以保证 UV 连续
        for (let i = 0; i <= seg; i++) {
            const u = i / seg, phi = u * Math.PI * 2;
            const cx = Math.cos(phi), sz = Math.sin(phi);
            P.push(cx * r, -h2, sz * r); N.push(cx, 0, sz); UV.push(u, 0);
            P.push(cx * r, h2, sz * r); N.push(cx, 0, sz); UV.push(u, 1);
        }
        for (let i = 0; i < seg; i++) {
            const a = i * 2, b = a + 1, c = a + 3, d = a + 2;
            // 外侧 CCW：底_i → 顶_i → 顶_{i+1}，再 底_i → 顶_{i+1} → 底_{i+1}
            I.push(a, b, c, a, c, d);
        }

        if (caps) {
            // 顶盖
            const baseTop = P.length / 3;
            P.push(0, h2, 0); N.push(0, 1, 0); UV.push(0.5, 0.5);
            for (let i = 0; i <= seg; i++) {
                const u = i / seg, phi = u * Math.PI * 2;
                const cx = Math.cos(phi), sz = Math.sin(phi);
                P.push(cx * r, h2, sz * r); N.push(0, 1, 0);
                UV.push(0.5 + cx * 0.5, 0.5 + sz * 0.5);
            }
            for (let i = 0; i < seg; i++) {
                // 从上方看 CCW：圆心 → 下一段 → 本段
                I.push(baseTop, baseTop + 2 + i, baseTop + 1 + i);
            }
            // 底盖（法线朝下，绕序相反）
            const baseBot = P.length / 3;
            P.push(0, -h2, 0); N.push(0, -1, 0); UV.push(0.5, 0.5);
            for (let i = 0; i <= seg; i++) {
                const u = i / seg, phi = u * Math.PI * 2;
                const cx = Math.cos(phi), sz = Math.sin(phi);
                P.push(cx * r, -h2, sz * r); N.push(0, -1, 0);
                UV.push(0.5 + cx * 0.5, 0.5 + sz * 0.5);
            }
            for (let i = 0; i < seg; i++) {
                I.push(baseBot, baseBot + 1 + i, baseBot + 2 + i);
            }
        }
        return spec(o.name || "cylinder", P, N, UV, I);
    }

    // ------------------------------------------------------------------ 圆锥台
    /**
     * 沿 Y 轴的圆锥台（frustum）：下口半径 rBot、上口半径 rTop、高 h。
     * 侧面法线带竖直分量（斜率决定），所以灯罩上下沿有正确的明暗过渡；
     * caps 默认 false —— 灯罩是两头通的，加了盖子就不透光了。
     */
    function frustum(rBot, rTop, h, opt) {
        const o = opt || {};
        const seg = o.seg || 48;
        const caps = o.caps === true;
        const P = [], N = [], UV = [], I = [];
        const h2 = h / 2;
        // 母线斜率：从下口到上口半径变化 dr，法线的竖直分量 = dr / √(dr² + h²)
        const dr = rBot - rTop;
        const nl = Math.sqrt(dr * dr + h * h);

        for (let i = 0; i <= seg; i++) {
            const u = i / seg, phi = u * Math.PI * 2;
            const cx = Math.cos(phi), sz = Math.sin(phi);
            const nx = (cx * h) / nl, ny = dr / nl, nz = (sz * h) / nl;
            P.push(cx * rBot, -h2, sz * rBot); N.push(nx, ny, nz); UV.push(u, 0);
            P.push(cx * rTop, h2, sz * rTop); N.push(nx, ny, nz); UV.push(u, 1);
        }
        for (let i = 0; i < seg; i++) {
            const a = i * 2, b = a + 1, c = a + 3, d = a + 2;
            I.push(a, b, c, a, c, d);
        }

        if (caps) {
            const baseTop = P.length / 3;
            P.push(0, h2, 0); N.push(0, 1, 0); UV.push(0.5, 0.5);
            for (let i = 0; i <= seg; i++) {
                const u = i / seg, phi = u * Math.PI * 2;
                const cx = Math.cos(phi), sz = Math.sin(phi);
                P.push(cx * rTop, h2, sz * rTop); N.push(0, 1, 0);
                UV.push(0.5 + cx * 0.5, 0.5 + sz * 0.5);
            }
            for (let i = 0; i < seg; i++) I.push(baseTop, baseTop + 2 + i, baseTop + 1 + i);

            const baseBot = P.length / 3;
            P.push(0, -h2, 0); N.push(0, -1, 0); UV.push(0.5, 0.5);
            for (let i = 0; i <= seg; i++) {
                const u = i / seg, phi = u * Math.PI * 2;
                const cx = Math.cos(phi), sz = Math.sin(phi);
                P.push(cx * rBot, -h2, sz * rBot); N.push(0, -1, 0);
                UV.push(0.5 + cx * 0.5, 0.5 + sz * 0.5);
            }
            for (let i = 0; i < seg; i++) I.push(baseBot, baseBot + 1 + i, baseBot + 2 + i);
        }
        return spec(o.name || "frustum", P, N, UV, I);
    }

    // ------------------------------------------------------------------ 圆锥
    /** 锥尖朝 +Y，底面在 -Y。y 轴为轴。 */
    function cone(r, h, opt) {
        const o = opt || {};
        const seg = o.seg || 48;
        const cap = o.cap !== false;
        const P = [], N = [], UV = [], I = [];
        const h2 = h / 2;
        // 锥面法线的竖直分量：斜率 = r/h → n_y = r/√(r²+h²)
        const nl = Math.sqrt(r * r + h * h);

        for (let i = 0; i <= seg; i++) {
            const u = i / seg, phi = u * Math.PI * 2;
            const cx = Math.cos(phi), sz = Math.sin(phi);
            // 底面边缘
            P.push(cx * r, -h2, sz * r);
            N.push((cx * h) / nl, r / nl, (sz * h) / nl);
            UV.push(u, 0);
            // 锥尖（每个侧面三角形一个顶点，UV 与底面同 u）
            P.push(0, h2, 0);
            N.push((cx * h) / nl, r / nl, (sz * h) / nl);
            UV.push(u, 1);
        }
        for (let i = 0; i < seg; i++) {
            const a = i * 2, b = a + 2;     // 本段底面边缘 / 下一段底面边缘
            I.push(a, a + 1, b);            // 底 → 尖 → 下一段底
        }
        if (cap) {
            const base = P.length / 3;
            P.push(0, -h2, 0); N.push(0, -1, 0); UV.push(0.5, 0.5);
            for (let i = 0; i <= seg; i++) {
                const u = i / seg, phi = u * Math.PI * 2;
                const cx = Math.cos(phi), sz = Math.sin(phi);
                P.push(cx * r, -h2, sz * r); N.push(0, -1, 0);
                UV.push(0.5 + cx * 0.5, 0.5 + sz * 0.5);
            }
            for (let i = 0; i < seg; i++) I.push(base, base + 1 + i, base + 2 + i);
        }
        return spec(o.name || "cone", P, N, UV, I);
    }

    AP3.Geo.Primitives = { plane, box, sphere, torus, cylinder, frustum, cone, pushQuad };
})();
