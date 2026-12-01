// scene.js — 场景容器
// 只做"装东西 + 查询 + 分组"，不做任何渲染决策；渲染器需要什么就问它要。
// 选做扩展（多光源阴影 / 透明排序 / 后处理）都从这里取数据，不必碰具体物体。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Scene = AP3.Scene || {};

AP3.Scene.Scene = function () {
    const objects = [];
    const lights = [];
    let ambient = { sky: [0.10, 0.12, 0.16], ground: [0.05, 0.05, 0.06], intensity: 0.6 };

    const scene = {
        objects,
        lights,

        add(obj) { objects.push(obj); return obj; },
        addLight(light) { lights.push(light); return light; },
        get(id) { return objects.find(o => o.id === id) || null; },
        remove(id) {
            const i = objects.findIndex(o => o.id === id);
            if (i >= 0) objects.splice(i, 1);
        },
        setAmbient(a) { ambient = Object.assign({}, ambient, a); return scene; },
        getAmbient() { return ambient; },

        /** 每帧刷新所有物体的矩阵（物体数量很少，逐个算比做脏标记简单可靠）。 */
        update() { objects.forEach(o => o.updateMatrix()); return scene; },

        pickables() { return objects.filter(o => o.pickable && o.visible); },
        opaque() { return objects.filter(o => o.material.opacity >= 1 && o.visible); },

        /** 透明物体：按到相机的距离从远到近排序（先画远处，混合才正确）。 */
        transparent(camPos) {
            return objects
                .filter(o => o.material.opacity < 1 && o.visible)
                .sort((a, b) => dist2(b.center(), camPos) - dist2(a.center(), camPos));
        },

        /** 场景整体包围盒：阴影正交范围自动拟合、相机取景都用它。 */
        bounds() {
            const min = [Infinity, Infinity, Infinity];
            const max = [-Infinity, -Infinity, -Infinity];
            objects.forEach(o => {
                if (!o.visible) return;
                for (let k = 0; k < 3; k++) {
                    if (o.worldB.min[k] < min[k]) min[k] = o.worldB.min[k];
                    if (o.worldB.max[k] > max[k]) max[k] = o.worldB.max[k];
                }
            });
            if (!isFinite(min[0])) return { min: [0, 0, 0], max: [0, 0, 0], center: [0, 0, 0], radius: 1 };
            return {
                min, max,
                center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
                radius: Math.sqrt(Math.pow((max[0] - min[0]) / 2, 2) +
                                  Math.pow((max[1] - min[1]) / 2, 2) +
                                  Math.pow((max[2] - min[2]) / 2, 2))
            };
        },

        triangleCount() {
            let n = 0;
            objects.forEach(o => { n += o.mesh.triangles; });
            return n;
        }
    };

    function dist2(a, b) {
        return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
    }

    return scene;
};
