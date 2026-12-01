// object.js — 场景物体：网格 + 材质 + 变换 + 渲染标志位
// 变换约定：model = T · Ry · Rx · Rz · S（列向量右乘，最右边的缩放最先作用）
//   角度单位是"度"（与教材 MV.js 的 rotate 一致）。
// 每个物体自己维护 模型矩阵 / 法线矩阵 / 世界包围盒，渲染器只管取用。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Scene = AP3.Scene || {};

AP3.Scene.Object = function (cfg) {
    const c = cfg || {};

    const obj = {
        id: c.id,
        name: c.name || c.id,
        mesh: c.mesh,
        material: c.material,
        pos: c.pos ? c.pos.slice() : [0, 0, 0],
        rot: c.rot ? c.rot.slice() : [0, 0, 0],   // [x, y, z] 度
        scale: c.scale !== undefined
            ? (Array.isArray(c.scale) ? c.scale.slice() : [c.scale, c.scale, c.scale])
            : [1, 1, 1],
        pickable: c.pickable !== false,
        castShadow: c.castShadow !== false,
        // 分光源投影开关：给透光物体（布灯罩）单独关掉某一趟阴影图时用
        castShadowSun: c.castShadowSun !== false,
        castShadowPoint: c.castShadowPoint !== false,
        receiveShadow: c.receiveShadow !== false,
        visible: c.visible !== false,
        // 只进阴影 pass、不进主 pass 的辅助物体（给开口灯罩补一个投影面）
        shadowOnly: c.shadowOnly === true,
        // 渲染顺序提示：不透明物体按它排序、透明物体按距离排序
        layer: c.layer || "default",

        model: mat4(),
        normalMat: mat3(),
        worldB: null
    };

    obj.updateMatrix = function () {
        const m = mult(translate(obj.pos[0], obj.pos[1], obj.pos[2]),
            mult(rotate(obj.rot[1], 0, 1, 0),
                mult(rotate(obj.rot[0], 1, 0, 0),
                    mult(rotate(obj.rot[2], 0, 0, 1),
                        scale(obj.scale[0], obj.scale[1], obj.scale[2])))));
        obj.model = m;
        obj.normalMat = normalMatrix(m);
        obj.worldB = AP3.Core.Mesh.worldBounds(obj.mesh.bounds, m);
        return obj;
    };

    obj.center = function () { return obj.worldB ? obj.worldB.center : obj.pos; };

    obj.updateMatrix();
    return obj;
};
