// tangent.js — 由 位置 + UV 自动生成切线（法线贴图需要 TBN 基）
// 为什么需要：法线贴图存的是"切线空间"法线，要把贴图里的 (r,g,b) 还原到世界空间，
// 必须有每个顶点的切线 T 与副切线 B（B = cross(N, T) * 手性）。
// 做法：逐三角形按 UV 的微分求 T/B 并累加到三个顶点，最后正交化。
// 好处：所有基本体（球/环/柱/锥/盒）共用一套代码，不会出现"某个几何没切线"。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Geo = AP3.Geo || {};

AP3.Geo.computeTangents = function (spec) {
    const pos = spec.positions, uv = spec.uvs, nrm = spec.normals, idx = spec.indices;
    if (!pos || !uv || !nrm || !idx) {
        // 没有 UV/索引就不做法线贴图，给一个零切线让 attribute 仍然可用
        spec.tangents = new Float32Array(pos.length / 3 * 4);
        return spec;
    }
    const vCount = pos.length / 3;
    const tan = new Float32Array(vCount * 3);
    const bit = new Float32Array(vCount * 3);

    for (let i = 0; i < idx.length; i += 3) {
        const ia = idx[i], ib = idx[i + 1], ic = idx[i + 2];

        const ax = pos[ia * 3], ay = pos[ia * 3 + 1], az = pos[ia * 3 + 2];
        const bx = pos[ib * 3], by = pos[ib * 3 + 1], bz = pos[ib * 3 + 2];
        const cx = pos[ic * 3], cy = pos[ic * 3 + 1], cz = pos[ic * 3 + 2];

        const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
        const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;

        const au = uv[ia * 2], av = uv[ia * 2 + 1];
        const bu = uv[ib * 2], bv = uv[ib * 2 + 1];
        const cu = uv[ic * 2], cv = uv[ic * 2 + 1];
        const du1 = bu - au, dv1 = bv - av;
        const du2 = cu - au, dv2 = cv - av;

        const det = du1 * dv2 - du2 * dv1;
        if (Math.abs(det) < 1e-9) continue;   // 退化三角形（如球极点）
        const r = 1.0 / det;

        const tx = (e1x * dv2 - e2x * dv1) * r;
        const ty = (e1y * dv2 - e2y * dv1) * r;
        const tz = (e1z * dv2 - e2z * dv1) * r;
        const bxv = (e2x * du1 - e1x * du2) * r;
        const byv = (e2y * du1 - e1y * du2) * r;
        const bzv = (e2z * du1 - e1z * du2) * r;

        [ia, ib, ic].forEach(v => {
            tan[v * 3] += tx; tan[v * 3 + 1] += ty; tan[v * 3 + 2] += tz;
            bit[v * 3] += bxv; bit[v * 3 + 1] += byv; bit[v * 3 + 2] += bzv;
        });
    }

    spec.tangents = new Float32Array(vCount * 4);
    for (let v = 0; v < vCount; v++) {
        let tx = tan[v * 3], ty = tan[v * 3 + 1], tz = tan[v * 3 + 2];
        const nx = nrm[v * 3], ny = nrm[v * 3 + 1], nz = nrm[v * 3 + 2];

        // 去掉法线方向上的分量（Gram-Schmidt），保证 T ⟂ N
        const d = tx * nx + ty * ny + tz * nz;
        tx -= nx * d; ty -= ny * d; tz -= nz * d;
        let len = Math.sqrt(tx * tx + ty * ty + tz * tz);
        if (len < 1e-9) {
            // 退化：随便取一个与 N 垂直的方向
            if (Math.abs(nx) < 0.9) { tx = 0; ty = -nz; tz = ny; }
            else { tx = -nz; ty = 0; tz = nx; }
            len = Math.sqrt(tx * tx + ty * ty + tz * tz);
        }
        tx /= len; ty /= len; tz /= len;

        // 手性：B 的累加方向与 cross(N,T) 是否一致
        const cx = ny * tz - nz * ty;
        const cy = nz * tx - nx * tz;
        const cz = nx * ty - ny * tx;
        const w = (cx * bit[v * 3] + cy * bit[v * 3 + 1] + cz * bit[v * 3 + 2]) < 0 ? -1 : 1;

        spec.tangents[v * 4] = tx;
        spec.tangents[v * 4 + 1] = ty;
        spec.tangents[v * 4 + 2] = tz;
        spec.tangents[v * 4 + 3] = w;
    }
    return spec;
};
