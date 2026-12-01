// camera.js — 轨道相机（环绕 / 平移 / 缩放 + 视图与投影矩阵）
// 相机只负责"怎么观察"，不关心场景内容；渲染器从它取 view / proj。
// 角度约定：azimuth 绕 Y 轴（0° 在 +Z 方向），elevation 是俯仰角（正 = 从上方俯视）。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Scene = AP3.Scene || {};

AP3.Scene.Camera = function (opt) {
    const o = opt || {};
    const cfg = {
        azimuth: o.azimuth !== undefined ? o.azimuth : 32,
        elevation: o.elevation !== undefined ? o.elevation : 17,
        distance: o.distance !== undefined ? o.distance : 9,
        target: o.target ? o.target.slice() : [0, 1.4, 0],
        fov: o.fov || 45,
        near: o.near || 0.1,
        far: o.far || 80,
        minDistance: o.minDistance || 2.0,
        maxDistance: o.maxDistance || 40,
        minElevation: -5,
        maxElevation: 84,
        projection: o.projection || "perspective",
        orthoHeight: o.orthoHeight || 8
    };
    const home = {
        azimuth: cfg.azimuth, elevation: cfg.elevation,
        distance: cfg.distance, target: cfg.target.slice()
    };
    let aspect = 1;
    let autoRotate = false;
    let autoSpeed = 3.5;      // 度/秒

    function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

    const cam = {
        cfg,
        get aspect() { return aspect; },
        setAspect(a) { aspect = a > 0 ? a : 1; },

        /** 拖拽环绕：像素位移 → 角度。dx 向右、dy 向下为正。 */
        orbit(dx, dy) {
            const k = 0.32;
            cfg.azimuth -= dx * k;
            cfg.elevation = clamp(cfg.elevation + dy * k, cfg.minElevation, cfg.maxElevation);
            if (cfg.azimuth > 180) cfg.azimuth -= 360;
            if (cfg.azimuth < -180) cfg.azimuth += 360;
        },

        /** 平移：沿相机的右/上方向移动注视点，速度随距离缩放（近处慢、远处快）。
         *
         *  注意矩阵下标：MV.js 的 lookAt 用列主序存放，数学上的第 0 行（相机右方向 u）
         *  落在 m[0], m[4], m[8]；第 1 行（相机上方向 v）落在 m[1], m[5], m[9]。
         *  （早期版本错取了 m[0..2] 当"右"，那是把三行的 x 分量混在一起，
         *    只有视角正对 -Z 时才凑巧等于 (1,0,0)，视角一偏就串轴。）
         */
        pan(dx, dy, viewportHeight) {
            const v = cam.viewMatrix();
            const right = normalize([v[0], v[4], v[8]]);
            const up = normalize([v[1], v[5], v[9]]);
            const scale = (2 * cfg.distance * Math.tan(cfg.fov * Math.PI / 360)) /
                          Math.max(1, viewportHeight);
            for (let i = 0; i < 3; i++) cfg.target[i] += (-dx * right[i] + dy * up[i]) * scale;
        },

        /** 滚轮缩放：指数式，滚一格固定比例。 */
        zoom(deltaY) {
            cfg.distance = clamp(cfg.distance * Math.exp(deltaY * 0.0012),
                cfg.minDistance, cfg.maxDistance);
        },

        reset() {
            cfg.azimuth = home.azimuth;
            cfg.elevation = home.elevation;
            cfg.distance = home.distance;
            cfg.target = home.target.slice();
        },

        setAutoRotate(on) { autoRotate = !!on; },
        isAutoRotating() { return autoRotate; },
        setProjection(p) { cfg.projection = p; },
        toggleProjection() {
            cfg.projection = (cfg.projection === "perspective") ? "ortho" : "perspective";
        },
        update(dt) {
            if (autoRotate) cfg.azimuth += autoSpeed * dt;
        },

        /** 眼点位置（由球坐标算出）。 */
        position() {
            const az = cfg.azimuth * Math.PI / 180;
            const el = cfg.elevation * Math.PI / 180;
            const ce = Math.cos(el);
            return [
                cfg.target[0] + cfg.distance * ce * Math.sin(az),
                cfg.target[1] + cfg.distance * Math.sin(el),
                cfg.target[2] + cfg.distance * ce * Math.cos(az)
            ];
        },

        viewMatrix() {
            return lookAt(cam.position(), cfg.target, [0, 1, 0]);
        },

        projMatrix() {
            if (cfg.projection === "ortho") {
                // 正交：与透视保持大致相同的取景范围，便于直观对比
                const h = cfg.orthoHeight;
                const w = h * aspect;
                return ortho(-w / 2, w / 2, -h / 2, h / 2, cfg.near, cfg.far);
            }
            return perspective(cfg.fov, aspect, cfg.near, cfg.far);
        },

        /** 屏幕像素 → NDC（用于拾取）。y 需要翻转：屏幕向下为正，NDC 向上为正。 */
        screenToNdc(px, py, canvas) {
            return [
                (px / canvas.clientWidth) * 2 - 1,
                1 - (py / canvas.clientHeight) * 2
            ];
        }
    };
    return cam;
};
