// mesh.js — 几何数据 → GPU 缓冲（VAO）的封装
// 关键约定：attribute 位置固定（与着色器里的 layout(location = n) 一一对应）
//   0 → aPos    vec3  顶点位置
//   1 → aNormal vec3  法线
//   2 → aUV     vec2  纹理坐标
//   3 → aTangent vec4 切线 (xyz=切线方向, w=副切线手性 ±1)，供法线贴图用
// 因为位置固定，**同一份 VAO 可以被主渲染 / 阴影 / 拾取 / 描边四套着色器复用**，
// 新增一个 pass 时不必再复制几何。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Core = AP3.Core || {};

AP3.Core.Mesh = (function () {

    const ATTR = { POS: 0, NORMAL: 1, UV: 2, TANGENT: 3 };

    function toF32(arr) { return arr instanceof Float32Array ? arr : new Float32Array(arr); }

    /**
     * @param {WebGL2RenderingContext} gl
     * @param {object} spec {positions, normals, uvs, tangents, indices}
     * @param {object} opt  {name, mode}
     */
    function Mesh(gl, spec, opt) {
        const o = opt || {};
        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);

        const buffers = [];
        function attach(location, data, size) {
            if (!data) return;
            const arr = toF32(data);
            const buf = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, buf);
            gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
            gl.enableVertexAttribArray(location);
            gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
            buffers.push(buf);
            return arr.length / size;
        }

        const vertCount = attach(ATTR.POS, spec.positions, 3);
        attach(ATTR.NORMAL, spec.normals, 3);
        attach(ATTR.UV, spec.uvs, 2);
        attach(ATTR.TANGENT, spec.tangents, 4);

        let indexBuffer = null, indexCount = vertCount;
        if (spec.indices && spec.indices.length) {
            const idx = spec.indices instanceof Uint32Array
                ? spec.indices : new Uint32Array(spec.indices);
            indexBuffer = gl.createBuffer();
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
            gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
            indexCount = idx.length;
        }
        gl.bindVertexArray(null);

        // 包围盒（模型空间）：拾取/阴影裁剪/正交范围自动拟合都要用
        const bounds = computeBounds(spec.positions);

        const mesh = {
            name: o.name || (spec.name || "mesh"),
            vao,
            vertCount,
            indexCount,
            indexed: !!indexBuffer,
            mode: o.mode !== undefined ? o.mode : gl.TRIANGLES,
            bounds,
            triangles: indexBuffer ? indexCount / 3 : vertCount / 3,
            draw() {
                gl.bindVertexArray(vao);
                if (indexBuffer) gl.drawElements(mesh.mode, indexCount, gl.UNSIGNED_INT, 0);
                else gl.drawArrays(mesh.mode, 0, vertCount);
                gl.bindVertexArray(null);
            },
            dispose() {
                buffers.forEach(b => gl.deleteBuffer(b));
                if (indexBuffer) gl.deleteBuffer(indexBuffer);
                gl.deleteVertexArray(vao);
            }
        };
        return mesh;
    }

    function computeBounds(positions) {
        const min = [Infinity, Infinity, Infinity];
        const max = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < positions.length; i += 3) {
            for (let k = 0; k < 3; k++) {
                const v = positions[i + k];
                if (v < min[k]) min[k] = v;
                if (v > max[k]) max[k] = v;
            }
        }
        if (!isFinite(min[0])) { min[0] = min[1] = min[2] = 0; max[0] = max[1] = max[2] = 0; }
        return {
            min, max,
            center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
            radius: Math.sqrt(
                Math.pow((max[0] - min[0]) / 2, 2) +
                Math.pow((max[1] - min[1]) / 2, 2) +
                Math.pow((max[2] - min[2]) / 2, 2))
        };
    }

    /** 把模型空间包围盒变换到世界空间（8 个角点取 min/max，够用且便宜）。 */
    function worldBounds(meshBounds, modelMatrix) {
        const min = [Infinity, Infinity, Infinity];
        const max = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < 8; i++) {
            const p = [
                (i & 1) ? meshBounds.max[0] : meshBounds.min[0],
                (i & 2) ? meshBounds.max[1] : meshBounds.min[1],
                (i & 4) ? meshBounds.max[2] : meshBounds.min[2]
            ];
            const x = modelMatrix[0] * p[0] + modelMatrix[4] * p[1] + modelMatrix[8] * p[2] + modelMatrix[12];
            const y = modelMatrix[1] * p[0] + modelMatrix[5] * p[1] + modelMatrix[9] * p[2] + modelMatrix[13];
            const z = modelMatrix[2] * p[0] + modelMatrix[6] * p[1] + modelMatrix[10] * p[2] + modelMatrix[14];
            if (x < min[0]) min[0] = x; if (x > max[0]) max[0] = x;
            if (y < min[1]) min[1] = y; if (y > max[1]) max[1] = y;
            if (z < min[2]) min[2] = z; if (z > max[2]) max[2] = z;
        }
        return {
            min, max,
            center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
            radius: Math.sqrt(
                Math.pow((max[0] - min[0]) / 2, 2) +
                Math.pow((max[1] - min[1]) / 2, 2) +
                Math.pow((max[2] - min[2]) / 2, 2))
        };
    }

    // 导出：Mesh 本身是构造器（new AP3.Core.Mesh(...)），
    // 常量与静态工具挂在它身上，调用方式为 AP3.Core.Mesh.worldBounds(...)
    Mesh.ATTR = ATTR;
    Mesh.computeBounds = computeBounds;
    Mesh.worldBounds = worldBounds;
    return Mesh;
})();
