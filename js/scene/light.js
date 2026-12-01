// light.js — 光源定义与"打包上传"
// 着色器里用一个定长数组 + 类型分支处理所有光源（GLSL 不支持变长数组），
// 因此这里负责把 JS 侧的灯对象整理成扁平数组，每帧一次 uniform 上传。
// 类型编码：0 = 方向光（只有方向），1 = 点光（位置 + 衰减范围）

"use strict";
window.AP3 = window.AP3 || {};
AP3.Scene = AP3.Scene || {};

AP3.Scene.Light = (function () {

    /** 方向光。dir 指向"光传播方向"（从窗口射入的方向）。 */
    function directional(o) {
        const dir = normalize(vec3(o.dir[0], o.dir[1], o.dir[2]));
        return {
            id: o.id || "dir",
            name: o.name || "方向光",
            type: 0,
            dir: [dir[0], dir[1], dir[2]],
            color: o.color || [1, 1, 1],
            intensity: o.intensity !== undefined ? o.intensity : 1,
            castShadow: !!o.castShadow,
            range: 0
        };
    }

    /** 点光。range 是"有效半径"，超出后平滑衰减到 0。 */
    function point(o) {
        return {
            id: o.id || "point",
            name: o.name || "点光",
            type: 1,
            pos: o.pos ? o.pos.slice() : [0, 2, 0],
            color: o.color || [1, 1, 1],
            intensity: o.intensity !== undefined ? o.intensity : 1,
            range: o.range !== undefined ? o.range : 6,
            castShadow: !!o.castShadow
        };
    }

    /**
     * 打包成着色器数组。超过 maxCount 的光源会被忽略并告警（配置错误应该被发现）。
     * @returns {{count:number, types:Int32Array, pos:Float32Array, dir:Float32Array,
     *           color:Float32Array, range:Float32Array}}
     */
    function pack(lights, maxCount) {
        const max = maxCount || 4;
        const n = Math.min(lights.length, max);
        if (lights.length > max) {
            console.warn(`光源数量 ${lights.length} 超过上限 ${max}，多余的光源不会生效`);
        }
        const types = new Int32Array(max);
        const pos = new Float32Array(max * 3);
        const dir = new Float32Array(max * 3);
        const color = new Float32Array(max * 4);
        const range = new Float32Array(max);

        for (let i = 0; i < n; i++) {
            const l = lights[i];
            types[i] = l.type;
            if (l.type === 0) {
                dir[i * 3] = l.dir[0]; dir[i * 3 + 1] = l.dir[1]; dir[i * 3 + 2] = l.dir[2];
            } else {
                pos[i * 3] = l.pos[0]; pos[i * 3 + 1] = l.pos[1]; pos[i * 3 + 2] = l.pos[2];
            }
            color[i * 4] = l.color[0];
            color[i * 4 + 1] = l.color[1];
            color[i * 4 + 2] = l.color[2];
            color[i * 4 + 3] = l.intensity;      // 第 4 通道存强度，省一个数组
            range[i] = l.range || 1;
        }
        return { count: n, types, pos, dir, color, range };
    }

    return { directional, point, pack };
})();
