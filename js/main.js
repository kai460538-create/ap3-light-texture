// main.js — 应用入口：装配（配置 → 场景 → 渲染器）+ 输入 + 主循环
// 分层约定：本文件是唯一"知道所有模块"的地方，其他模块之间只依赖接口。
// P1 目标：单个演示球 + 一盏方向光，验证 Phong 明暗与相机交互是否正确。

"use strict";
(function () {

    const C = AP3.Config;
    const GL = AP3.Core.GL;
    const Core = AP3.Core;
    const SceneNS = AP3.Scene;

    let gl = null, canvas = null;
    let textures = null, camera = null, scene = null, renderer = null, picker = null, hud = null, panel = null;

    // 自适应画质三档：scale = 渲染缓冲相对 CSS 尺寸的倍率，soft = 方向光 PCF 柔和度
    const QUALITY_TIERS = [
        { id: "high", label: "高", scale: 1.00, soft: 1.0 },
        { id: "balanced", label: "均衡", scale: 0.80, soft: 1.0 },
        { id: "low", label: "流畅", scale: 0.65, soft: 0.0 }
    ];
    let qualityScale = 1.0;      // 当前档渲染倍率（resize 读取）

    // ---------------------------------------------------------------- 运行期状态
    // 唯一真源：面板 / 键盘 / 鼠标只改这里，渲染器每帧读这里
    const state = {
        phase: "P5",
        paused: false,
        lighting: {
            exposure: 1.0,
            useAmbient: true,
            useDiffuse: true,
            useSpecular: true,
            toonSteps: 4
        },
        shading: { model: "phong" },
        env: { sky: true, reflection: 1.0, skyIntensity: 1.0 },   // 环境贴图：天空背景 + 反射强度
        surface: { mode: "normal" },   // off / normal（法线贴图）/ bump（凹凸贴图）
        pick: { selectedId: null, outlineWidth: 2.4, outlineColor: [0.36, 0.68, 1.0] },   // P7：选中物体 + 描边样式
        shadow: {
            enabled: true,          // P6：方向光阴影贴图
            debug: false,           // V 键：把深度图铺在左下角
            size: 2048,             // 阴影贴图尺寸
            bias: 0.0035,           // 深度偏移
            normalOffset: 0.02,     // 采样点沿法线外推
            soft: 1.0               // PCF 半径（纹素）
        },
        pointShadow: {
            enabled: true,          // P8（E2）：点光立方体阴影
            size: 1024,
            bias: 0.010
        },
        compare: "off",             // P8（E3）：off / blinnToon / phongBlinn
        quality: { auto: true, tier: 0 },   // 自适应画质：自动开关 + 当前档（0 高 / 1 均衡 / 2 流畅）
        ui: { helpOpen: false, editObjectId: null }
    };
    AP3.App.state = state;

    // ----------------------------------------------------------------- 装配
    function buildScene() {
        const cfg = C.scene;
        const s = SceneNS.Scene();

        // 环境光
        s.setAmbient(cfg.ambient);

        // 光源
        cfg.lights.forEach(l => {
            const light = (l.type === "point") ? SceneNS.Light.point(l) : SceneNS.Light.directional(l);
            s.addLight(light);
        });

        // 材质 + 网格（同一份几何参数只创建一次 VAO，多个物体可共用）
        const materialCache = Object.create(null);
        Object.keys(cfg.materials).forEach(key => {
            materialCache[key] = SceneNS.Material.create(Object.assign({ id: key }, cfg.materials[key]));
        });

        const meshCache = Object.create(null);
        cfg.objects.forEach(o => {
            const key = o.geometry + "@" + JSON.stringify(o.params || {});
            if (!meshCache[key]) {
                meshCache[key] = new Core.Mesh(gl,
                    Core.Registry.buildGeometry(o.geometry, o.params || {}),
                    { name: o.id });
            }
            // 材质独立一份：拾取后单独调参不会牵动别的物体
            const src = materialCache[o.material];
            const mat = src ? src.clone() : SceneNS.Material.create({ id: o.material });
            mat.name = (cfg.materials[o.material] && cfg.materials[o.material].name) || o.material;

            s.add(new SceneNS.Object(Object.assign({}, o, {
                mesh: meshCache[key],
                material: mat
            })));
        });

        return s;
    }

    function applyShadingModel(name) {
        const idx = Core.Registry.shadingIndex(name);
        state.shading.model = name;
        scene.objects.forEach(o => { o.material.shadingModel = idx; });
    }

    function setComponents(flags) {
        Object.assign(state.lighting, flags);
    }

    // ---------------------------------------------------------------- 拾取 / 选中
    // 唯一真源是 state.pick.selectedId；HUD 的"选择"一行和面板的"编辑对象"都是它的视图。
    function selectObject(obj) {
        state.pick.selectedId = obj ? obj.id : null;
        if (obj) state.ui.editObjectId = obj.id;      // 选中后面板自动切到该物体的材质
        if (panel) panel.refresh();
        updateHud();
    }

    // 面板里显示的"当前选中"文字
    function selectedLabel() {
        const id = state.pick.selectedId;
        if (!id || !scene) return "无";
        const obj = scene.get(id);
        return obj ? `${obj.name} · ${obj.id}` : "无";
    }

    // ---------------------------------------------------------------- E3 分屏对比
    const COMPARE_LABELS = {
        blinnToon: ["Blinn-Phong", "Toon"],
        phongBlinn: ["Phong", "Blinn-Phong"]
    };

    function setCompare(mode) {
        state.compare = COMPARE_LABELS[mode] ? mode : "off";
        updateCompareLabels();
        if (panel) panel.refresh();
        updateHud();
    }

    function updateCompareLabels() {
        const bar = document.getElementById("compareBar");
        if (!bar) return;
        const labels = COMPARE_LABELS[state.compare];
        bar.classList.toggle("hidden", !labels);
        if (labels) {
            document.getElementById("cmpLeft").textContent = labels[0];
            document.getElementById("cmpRight").textContent = labels[1];
        }
    }

    // ---------------------------------------------------------------- 输入
    // 鼠标映射（最终方案）：
    //   左键拖动  = 环绕视角     左键单击 = 拾取物体
    //   中键拖动  = 平移视角     （右键不再参与，避免被鼠标手势扩展截走）
    //   滚轮      = 缩放
    function bindInput() {
        let drag = null;

        canvas.addEventListener("contextmenu", e => e.preventDefault());
        // 中键在 Windows 上默认触发"自动滚动"（那个四向圆点），必须单独拦掉
        canvas.addEventListener("mousedown", e => {
            if (e.button === 1) e.preventDefault();
        });
        canvas.addEventListener("auxclick", e => {
            if (e.button === 1) e.preventDefault();     // 中键在部分系统上会粘贴，拦掉
        });

        canvas.addEventListener("pointerdown", e => {
            // 只认左键（0）与中键（1）；右键和其他键直接忽略
            if (e.button !== 0 && e.button !== 1) return;
            canvas.setPointerCapture(e.pointerId);
            drag = {
                x0: e.clientX, y0: e.clientY,
                lx: e.clientX, ly: e.clientY,
                button: e.button, moved: 0, pan: e.button === 1
            };
            canvas.classList.add("dragging");
        });

        window.addEventListener("pointermove", e => {
            if (!drag) return;
            const dx = e.clientX - drag.lx;
            const dy = e.clientY - drag.ly;
            drag.lx = e.clientX; drag.ly = e.clientY;
            drag.moved += Math.abs(dx) + Math.abs(dy);

            if (drag.pan) {
                camera.pan(dx, dy, canvas.clientHeight);
            } else {
                camera.orbit(dx, dy);
            }
        });

        window.addEventListener("pointerup", e => {
            if (!drag) return;
            const wasClick = (!drag.pan && drag.button === 0 && drag.moved < 6);
            canvas.classList.remove("dragging");
            drag = null;
            if (wasClick) {
                // 单击：P7 起在这里做颜色编码拾取
                if (AP3.App.onClick) AP3.App.onClick(e.clientX, e.clientY);
            }
        });

        canvas.addEventListener("wheel", e => {
            e.preventDefault();
            camera.zoom(e.deltaY);
        }, { passive: false });

        window.addEventListener("keydown", e => {
            if (e.repeat) return;
            const key = e.key.toLowerCase();
            const L = state.lighting;

            if (key === "1") { L.useAmbient = !L.useAmbient; }
            else if (key === "2") { L.useDiffuse = !L.useDiffuse; }
            else if (key === "3") { L.useSpecular = !L.useSpecular; }
            else if (key === "0") { L.useAmbient = L.useDiffuse = L.useSpecular = true; }
            else if (key === "r") { camera.reset(); }
            else if (key === "n") {
                // 表面细节模式轮换：关闭 → 法线贴图 → 凹凸贴图 → 关闭
                const order = ["off", "normal", "bump"];
                const i = order.indexOf(state.surface.mode);
                state.surface.mode = order[(i + 1) % order.length];
            }
            else if (key === "h") { toggleHelp(); }
            else if (key === "s") { state.shadow.enabled = !state.shadow.enabled; }
            else if (key === "p") { state.pointShadow.enabled = state.pointShadow.enabled === false; }
            else if (key === "b") { setCompare("blinnToon"); }
            else if (key === "t") { setCompare("off"); }
            else if (key === "c") {
                const order = ["off", "blinnToon", "phongBlinn"];
                setCompare(order[(order.indexOf(state.compare) + 1) % order.length]);
            }
            else if (key === "v") { state.shadow.debug = !state.shadow.debug; }
            else if (key === "escape") { selectObject(null); }
            else if (key === " ") { state.paused = !state.paused; e.preventDefault(); }
            if (panel) panel.refresh();     // 键盘改了状态，面板要跟着回填
        });
    }

    let flashTimer = 0;
    function flash() {
        // 让 HUD 立刻反映状态变化（不等到下一个 0.2s 刷新）
        flashTimer = 0;
    }

    // ---------------------------------------------------------------- 参数面板
    function currentMaterial() {
        const obj = scene.get(state.ui.editObjectId) || scene.objects[0];
        return obj ? obj.material : null;
    }

    function buildPanel() {
        panel = AP3.UI.Panel.create("#panelBody");
        document.getElementById("panel").classList.remove("hidden");

        // ---- 光照：曝光 + 三分量 + 环境光强度 ----
        panel.section("光照 · 三分量");
        panel.slider({
            label: "曝光", min: 0.3, max: 2.2, step: 0.01,
            get: () => state.lighting.exposure,
            set: v => { state.lighting.exposure = v; }
        });
        panel.toggle({
            label: "环境光", tag: "1",
            get: () => state.lighting.useAmbient,
            set: v => { state.lighting.useAmbient = v; }
        });
        panel.toggle({
            label: "漫反射", tag: "2",
            get: () => state.lighting.useDiffuse,
            set: v => { state.lighting.useDiffuse = v; }
        });
        panel.toggle({
            label: "镜面反射", tag: "3",
            get: () => state.lighting.useSpecular,
            set: v => { state.lighting.useSpecular = v; }
        });
        panel.slider({
            label: "环境光强度", min: 0, max: 2, step: 0.01,
            get: () => scene.getAmbient().intensity,
            set: v => scene.setAmbient({ intensity: v })
        });

        // ---- 环境贴图（cubemap）：天空背景 + 反射 ----
        panel.section("环境贴图");
        panel.toggle({
            label: "天空背景",
            get: () => state.env.sky,
            set: v => { state.env.sky = v; }
        });
        panel.slider({
            label: "天空强度", min: 0, max: 2, step: 0.01,
            get: () => state.env.skyIntensity,
            set: v => { state.env.skyIntensity = v; }
        });
        panel.slider({
            label: "反射强度", min: 0, max: 2, step: 0.01,
            get: () => state.env.reflection,
            set: v => { state.env.reflection = v; }
        });
        panel.note("单个材质的反射率在「材质」段单独调。");

        // ---- 着色模型（E3 对比的开关，分屏对比在 P8 打开）----
        panel.section("着色模型");
        panel.radio({
            options: [
                { value: "phong", label: "Phong", desc: "教材经典：R = reflect(-L, N)" },
                { value: "blinn", label: "Blinn", desc: "半程向量 H = normalize(L+V)，高光更宽" },
                { value: "toon", label: "Toon", desc: "N·L 阶梯量化 + 硬阈值高光" }
            ],
            get: () => state.shading.model,
            set: v => applyShadingModel(v)
        });
        panel.slider({
            label: "Toon 台阶", min: 2, max: 8, step: 1, digits: 0,
            get: () => state.lighting.toonSteps,
            set: v => { state.lighting.toonSteps = Math.round(v); }
        });
        panel.radio({
            label: "分屏对比（E3）",
            options: [
                { value: "off", label: "关", desc: "单视图，用上面选的着色模型" },
                { value: "blinnToon", label: "Blinn | Toon", desc: "左 Blinn-Phong，右 Toon" },
                { value: "phongBlinn", label: "Phong | Blinn", desc: "左 Phong，右 Blinn-Phong" }
            ],
            get: () => state.compare,
            set: v => setCompare(v)
        });

        // ---- 表面细节：法线贴图 / 凹凸贴图（选做 E1）----
        panel.section("表面细节（E1）");
        panel.radio({
            options: [
                { value: "off", label: "关闭", desc: "只用几何法线，表面是平的" },
                { value: "normal", label: "法线", desc: "切线空间法线贴图 + TBN" },
                { value: "bump", label: "凹凸", desc: "高度图差分求斜率，现算法线" }
            ],
            get: () => state.surface.mode,
            set: v => { state.surface.mode = v; }
        });
        panel.slider({
            label: "扰动强度", min: 0, max: 4, step: 0.05,
            get: () => currentMaterial().normalStrength,
            set: v => { currentMaterial().normalStrength = v; }
        });

        // ---- 自适应画质：渲染倍率 + PCF 档位自动调节 ----
        panel.section("自适应画质");
        panel.toggle({
            label: "自动调节",
            get: () => state.quality.auto,
            set: v => { state.quality.auto = v; }
        });
        panel.radio({
            label: "画质档位",
            options: [
                { value: "0", label: "高", desc: "缓冲 100% + 9 次 PCF 柔影" },
                { value: "1", label: "均衡", desc: "缓冲 80% + 9 次 PCF 柔影" },
                { value: "2", label: "流畅", desc: "缓冲 65% + 硬阴影，弱显卡/软件渲染保底" }
            ],
            get: () => String(state.quality.tier),
            set: v => { state.quality.auto = false; applyTier(Number(v)); }
        });
        panel.note("自动模式按帧时间降档或升档，每档停留 2 秒防抖；软件渲染启动直接走流畅档。URL 加 quality=high|balanced|low 可固定档位。");

        // ---- 阴影（方向光阴影贴图，P6）----
        panel.section("阴影");
        panel.toggle({
            label: "阴影开关", tag: "S",
            get: () => state.shadow.enabled,
            set: v => { state.shadow.enabled = v; }
        });
        panel.select({
            label: "贴图尺寸",
            options: [512, 1024, 2048, 4096].map(n => ({ value: String(n), label: n + "²" })),
            get: () => String(state.shadow.size),
            set: v => {
                state.shadow.size = Number(v);
                if (renderer && renderer.shadowMap) renderer.shadowMap.setSize(state.shadow.size);
            }
        });
        panel.slider({
            label: "深度偏移", min: 0, max: 0.02, step: 0.0005, digits: 4,
            get: () => state.shadow.bias,
            set: v => { state.shadow.bias = v; }
        });
        panel.slider({
            label: "法线偏移", min: 0, max: 0.08, step: 0.001, digits: 3,
            get: () => state.shadow.normalOffset,
            set: v => { state.shadow.normalOffset = v; }
        });
        panel.slider({
            label: "柔和度", min: 0, max: 2, step: 0.25,
            get: () => state.shadow.soft,
            set: v => { state.shadow.soft = v; }
        });
        panel.toggle({
            label: "深度图可视化", tag: "V",
            get: () => state.shadow.debug,
            set: v => { state.shadow.debug = v; }
        });
        panel.note("偏移只修正深度比较值，防止自阴影；柔和度是 PCF 采样半径。");

        // ---- 点光立方体阴影（E2）----
        panel.section("点光阴影（E2）");
        panel.toggle({
            label: "点光阴影", tag: "P",
            get: () => state.pointShadow.enabled !== false,
            set: v => { state.pointShadow.enabled = v; }
        });
        panel.select({
            label: "点光贴图尺寸",
            options: [512, 1024, 2048].map(s => ({ value: s, label: s + "²" })),
            get: () => state.pointShadow.size,
            set: v => {
                state.pointShadow.size = Number(v);
                if (renderer && renderer.pointShadow) renderer.pointShadow.setSize(state.pointShadow.size);
            },
            onChange: () => panel.refresh()
        });
        panel.slider({
            label: "点光偏移", min: 0, max: 0.06, step: 0.001, digits: 3,
            get: () => state.pointShadow.bias,
            set: v => { state.pointShadow.bias = v; }
        });
        panel.note("点光偏移用于修正自阴影。灯杆下的小圆影是 PCF 柔化采样落在影缘形成的，不是额外物体。");

        // ---- 拾取与高亮（P7）----
        panel.section("拾取与高亮");
        panel.value({ label: "当前选中", get: () => selectedLabel() });
        panel.slider({
            label: "描边宽度", min: 0, max: 6, step: 0.2, unit: " px",
            get: () => state.pick.outlineWidth,
            set: v => { state.pick.outlineWidth = v; }
        });
        panel.color({
            label: "描边颜色",
            get: () => state.pick.outlineColor,
            set: v => { state.pick.outlineColor = v.slice(); }
        });
        panel.button({
            label: "取消选择（Esc）",
            onClick: () => selectObject(null)
        });
        panel.note("每个物体用唯一 ID 色渲染，读回鼠标处一个像素判定。");

        // ---- 材质：下拉选对象，滑条直接改该物体的材质 ----
        panel.section("材质");
        panel.select({
            label: "编辑对象",
            options: scene.objects.map(o => ({ value: o.id, label: o.name })),
            get: () => state.ui.editObjectId,
            set: v => { state.ui.editObjectId = v; },
            onChange: v => { selectObject(scene.get(v)); }   // 下拉选谁，描边就移到谁身上
        });
        panel.color({
            label: "kd 漫反射色",
            get: () => currentMaterial().kd,
            set: v => { currentMaterial().kd = v.slice(); }
        });
        panel.color({
            label: "ks 镜面色",
            get: () => currentMaterial().ks,
            set: v => { currentMaterial().ks = v.slice(); }
        });
        panel.slider({
            label: "高光指数 n", min: 2, max: 512, step: 1, digits: 0,
            get: () => currentMaterial().shininess,
            set: v => { currentMaterial().shininess = v; }
        });
        panel.slider({
            label: "不透明度", min: 0.05, max: 1, step: 0.01,
            get: () => currentMaterial().opacity,
            set: v => { currentMaterial().opacity = v; }
        });
        panel.slider({
            label: "反射率", min: 0, max: 1, step: 0.01,
            get: () => currentMaterial().reflectivity,
            set: v => { currentMaterial().reflectivity = v; }
        });
        panel.slider({
            label: "粗糙度", min: 0, max: 1, step: 0.01,
            get: () => currentMaterial().roughness,
            set: v => { currentMaterial().roughness = v; }
        });

        // ---- 相机 ----
        panel.section("相机");
        panel.slider({
            label: "距离", min: 3, max: 26, step: 0.1,
            get: () => camera.cfg.distance,
            set: v => { camera.cfg.distance = v; }
        });
        panel.slider({
            label: "仰角", min: -5, max: 84, step: 1, digits: 0, unit: "°",
            get: () => camera.cfg.elevation,
            set: v => { camera.cfg.elevation = v; }
        });
        panel.toggle({
            label: "自动环绕",
            get: () => camera.isAutoRotating(),
            set: v => camera.setAutoRotate(v)
        });
        panel.button({
            label: "重置视角（R）",
            onClick: () => { camera.reset(); panel.refresh(); }
        });

        panel.refresh();
    }
    function buildHelp() {
        const table = document.getElementById("helpTable");
        table.innerHTML = C.help.map(([k, v]) =>
            `<tr><td>${k}</td><td>${v}</td></tr>`).join("");
        document.getElementById("helpTip").innerHTML =
            "光照三分量各自可关：只开环境 = 平光；只开漫反射 = 哑光；" +
            "只开镜面 = 黑底上的高光斑；全开 = 正常 Phong。";
        document.getElementById("helpBox").addEventListener("click", toggleHelp);
    }

    function toggleHelp() {
        state.ui.helpOpen = !state.ui.helpOpen;
        document.getElementById("helpBox").classList.toggle("hidden", !state.ui.helpOpen);
    }

    // ---------------------------------------------------------------- 尺寸 / 画质档位
    function resize() {
        const dpr = Math.min(window.devicePixelRatio || 1, C.canvas.maxPixelRatio);
        canvas.width = Math.floor(canvas.clientWidth * dpr * qualityScale);
        canvas.height = Math.floor(canvas.clientHeight * dpr * qualityScale);
        gl.viewport(0, 0, canvas.width, canvas.height);
    }

    // 切换画质档：改渲染倍率 + PCF 柔和度，并重设缓冲尺寸
    function applyTier(i) {
        state.quality.tier = i;
        const t = QUALITY_TIERS[i];
        qualityScale = t.scale;
        state.shadow.soft = t.soft;
        resize();
        if (panel) panel.refresh();
    }

    // ---------------------------------------------------------------- HUD
    let fpsAcc = 0, fpsFrames = 0, hudTimer = 0, fps = 0;
    let gpuName = "";      // GL 实际渲染器（排查是否掉回软件渲染）

    // 环境贴图这一行：哪张图、开没开天空、反射多强
    function envName() {
        const e = state.env;
        if (!textures || !textures.envTexture) return "无（加载失败）";
        return "cubemap · 天空 " + (e.sky ? "开" : "关");
    }

    function updateHud() {
        const L = state.lighting;
        const c = camera.cfg;
        const mark = on => on ? "开" : "关";
        const comp = [
            `环境 ${mark(L.useAmbient)}`,
            `漫反射 ${mark(L.useDiffuse)}`,
            `镜面 ${mark(L.useSpecular)}`
        ].join("  ");
        // 资源模式：file:// 下走内嵌 base64，http 下走原始文件
        const resMode = (AP3.Core.Assets ? AP3.Core.Assets.mode() : "外链") +
            (textures && textures.failed && textures.failed.length
                ? ` · 失败 ${textures.failed.length}` : "");

        const surfaceName = { off: "关闭", normal: "法线贴图", bump: "凹凸贴图" }[state.surface.mode];

        hud.update([
            { k: "帧率", v: fps.toFixed(1) + " fps" },
            { k: "画质", v: QUALITY_TIERS[state.quality.tier].label + "档 · " + (state.quality.auto ? "自动" : "手动") },
            { k: "显卡", v: gpuName || "未知" },
            { k: "绘制缓冲", v: canvas.width + "×" + canvas.height },
            { k: "三角面", v: String(renderer.stats.triangles) },
            { k: "绘制调用", v: String(renderer.stats.drawCalls) },
            { k: "物体 / 光源", v: `${scene.objects.length} / ${scene.lights.length}` },
            { k: "相机", v: `${c.azimuth.toFixed(0)}° / ${c.elevation.toFixed(0)}° / ${c.distance.toFixed(1)}` },
            { k: "着色模型", v: state.shading.model },
            { k: "表面细节", v: surfaceName + " · 强度 " + currentMaterial().normalStrength.toFixed(2) },
            { k: "环境", v: envName() },
            { k: "阴影", v: state.shadow.enabled
                ? state.shadow.size + "² · 投影 " + renderer.stats.shadowCasters + " 体 · 偏移 " + state.shadow.bias.toFixed(4)
                : "关" },
            { k: "点光阴影", v: state.pointShadow.enabled !== false
                ? renderer.pointShadow.info().size + "² ×6 面 · 投影 " + renderer.stats.pointCasters + " 体"
                : "关" },
            { k: "三分量", v: comp },
            { k: "对比", v: COMPARE_LABELS[state.compare]
                ? COMPARE_LABELS[state.compare].join(" | ") : "关" },
            { k: "资源", v: resMode },
            { k: "选择", v: selectedLabel() }
        ], { title: "渲染状态 · P8" });
    }

    // ---------------------------------------------------------------- 主循环
    let last = 0, firstFrame = true;
    // 自适应评估：帧时间 EMA、评估节拍、每档驻留计时、启动预热（前 3s 不调档）
    let frameEma = 0, adaptTick = 0, dwell = 0, warmup = 3;
    function frame(now) {
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;

        // 自适应调档：每 0.5s 评估一次，每档至少停留 2s（滞回防抖）
        warmup -= dt;
        if (state.quality.auto && warmup <= 0) {
            frameEma = frameEma ? frameEma * 0.9 + dt * 0.1 : dt;
            adaptTick += dt; dwell += dt;
            if (adaptTick >= 0.5 && dwell >= 2.0) {
                adaptTick = 0;
                let tier = state.quality.tier;
                if (frameEma > 0.0333 && tier < 2) { tier++; dwell = 0; }        // 低于约 30fps → 降档
                else if (frameEma < 0.020 && tier > 0) { tier--; dwell = 0; }    // 稳定高于约 50fps → 升档
                if (tier !== state.quality.tier) applyTier(tier);
            }
        }

        renderer.frame(dt);

        // 首帧渲染完必须立刻刷一次 HUD，否则会短暂显示"三角面 0 / 绘制调用 0"
        if (firstFrame) { firstFrame = false; updateHud(); }

        fpsAcc += dt; fpsFrames++;
        hudTimer += dt;
        if (fpsAcc >= 0.5) {
            fps = fpsFrames / fpsAcc;
            fpsAcc = 0; fpsFrames = 0;
        }
        if (hudTimer >= 0.2) { hudTimer = 0; updateHud(); }

        requestAnimationFrame(frame);
    }

    // ---------------------------------------------------------------- URL 参数
    // 仅用于调试与截图自动化（如 ?cam=120,25,10），不影响正常使用。
    function applyUrlParams() {
        const q = new URLSearchParams(location.search);
        const tgtParam = q.get("target");     // 例：?target=-2.4,1.5,-1.4
        if (tgtParam) {
            const parts = tgtParam.split(",").map(Number);
            if (parts.length === 3 && parts.every(n => isFinite(n))) camera.cfg.target = parts;
        }
        const camParam = q.get("cam");
        if (camParam) {
            const parts = camParam.split(",").map(Number);
            if (parts.length >= 3 && parts.every(n => isFinite(n))) {
                camera.cfg.azimuth = parts[0];
                camera.cfg.elevation = parts[1];
                camera.cfg.distance = parts[2];
            }
        }
        const comp = q.get("comp");       // 例：?comp=ambient,diffuse,specular / ?comp=none
        if (comp) {
            // 注意 URL 里的 "+" 会被解码成空格，所以分隔符同时接受 + , 和空白
            const on = comp.split(/[+,\s]+/).map(s => s.trim().toLowerCase()).filter(Boolean);
            state.lighting.useAmbient = on.includes("ambient") || on.includes("all");
            state.lighting.useDiffuse = on.includes("diffuse") || on.includes("all");
            state.lighting.useSpecular = on.includes("specular") || on.includes("all");
            if (on.includes("all") || on.includes("full")) {
                state.lighting.useAmbient = state.lighting.useDiffuse = state.lighting.useSpecular = true;
            }
        }
        const pause = q.get("pause");
        if (pause === "1") state.paused = true;

        const surface = q.get("surface");  // 例：?surface=off|normal|bump
        if (surface && ["off", "normal", "bump"].includes(surface)) {
            state.surface.mode = surface;
        }

        // ?select=wood_box：出图时预选某个物体（演示高亮 / 面板联动）
        const sel = q.get("select");
        if (sel) {
            AP3.App.select(sel);
        }

        // 点光阴影：?pshadow=0 关闭、?psm=2048 换尺寸、?psbias=0.02 调偏移
        const pshadow = q.get("pshadow");
        if (pshadow !== null) state.pointShadow.enabled = !(pshadow === "0" || pshadow === "off");
        const psm = q.get("psm");
        if (psm !== null && [512, 1024, 2048].includes(Number(psm))) {
            state.pointShadow.size = Number(psm);
            if (renderer && renderer.pointShadow) renderer.pointShadow.setSize(state.pointShadow.size);
        }
        const psbias = q.get("psbias");
        if (psbias !== null && isFinite(Number(psbias))) state.pointShadow.bias = Number(psbias);

        // 调试：?lampcast=0 让灯罩不参与投影（排查"灯下多一块影"用）
        const lampcast = q.get("lampcast");
        if (lampcast === "0") {
            const shade = scene.get("lamp_shade");
            if (shade) shade.castShadow = false;
        }

        // 分屏对比：?cmp=blinnToon / phongBlinn / off
        const cmp = q.get("cmp");
        if (cmp && COMPARE_LABELS[cmp]) state.compare = cmp;
        updateCompareLabels();

        // ?sky=0 关天空背景；?envg=0.6 调反射强度；?ski=0.7 调天空亮度（出图用）
        const sky = q.get("sky");
        if (sky !== null) state.env.sky = !(sky === "0" || sky === "off");
        const envg = q.get("envg");
        if (envg !== null && isFinite(Number(envg))) state.env.reflection = Number(envg);
        const ski = q.get("ski");
        if (ski !== null && isFinite(Number(ski))) state.env.skyIntensity = Number(ski);

        // 阴影相关：?shadow=0 关闭、?shmap=1024 尺寸、?shbias=0.004、?shsoft=1.5、?depthmap=1 可视化
        const shadow = q.get("shadow");
        if (shadow !== null) state.shadow.enabled = !(shadow === "0" || shadow === "off");
        const shmap = q.get("shmap");
        if (shmap !== null && [512, 1024, 2048, 4096].includes(Number(shmap))) {
            state.shadow.size = Number(shmap);
            if (renderer && renderer.shadowMap) renderer.shadowMap.setSize(state.shadow.size);
        }
        const shbias = q.get("shbias");
        if (shbias !== null && isFinite(Number(shbias))) state.shadow.bias = Number(shbias);
        const shsoft = q.get("shsoft");
        if (shsoft !== null && isFinite(Number(shsoft))) state.shadow.soft = Number(shsoft);
        if (q.get("depthmap") === "1") state.shadow.debug = true;
        if (q.get("shfull") === "1") { state.shadow.debug = true; state.shadow.fullScreen = true; }

        // 描边样式：?ow=0 关描边、?ow=4 加粗、?oc=ffcc33 换色（出图用）
        const ow = q.get("ow");
        if (ow !== null && isFinite(Number(ow))) state.pick.outlineWidth = Math.max(0, Math.min(6, Number(ow)));
        const oc = q.get("oc");
        if (oc && /^[0-9a-fA-F]{6}$/.test(oc)) {
            const n = parseInt(oc, 16);
            state.pick.outlineColor = [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
        }

        // ?quality=high|balanced|low：手动固定档位，同时关闭自动调节
        const quality = q.get("quality");
        if (quality) {
            const idx = QUALITY_TIERS.findIndex(t => t.id === quality);
            if (idx >= 0) { state.quality.auto = false; applyTier(idx); }
        }

        // ?ui=scene：出图用，隐藏面板 / HUD / 底部提示条，只留场景
        if (q.get("ui") === "scene") {            ["panel", "hud", "bottomBar", "title"].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.style.display = "none";
            });
        }
    }

    // ---------------------------------------------------------------- 启动
    async function main() {
        canvas = document.getElementById(C.canvas.id);
        gl = GL.getContext(canvas);
        if (!gl) {
            document.getElementById("hud").innerHTML =
                `<div style="color:#ff8a8a">WebGL2 不可用</div>`;
            return;
        }
        resize();
        window.addEventListener("resize", resize);

        // 取真实渲染器名字：若掉回 SwiftShader 之类的软件渲染，帧率会断崖式下跌
        const ri = gl.getExtension("WEBGL_debug_renderer_info");
        if (ri) gpuName = gl.getParameter(ri.UNMASKED_RENDERER_WEBGL);

        // 软件渲染（无 GPU 加速）启动即走流畅档，避免一开始就卡死
        if (/swiftshader|llvmpipe|software/i.test(gpuName || "")) {
            state.quality.tier = 2;
            qualityScale = QUALITY_TIERS[2].scale;
            state.shadow.soft = QUALITY_TIERS[2].soft;
            resize();
        }

        hud = AP3.UI.HUD.create("#hud");
        hud.update([{ k: "状态", v: "加载纹理…" }], { title: "AP3" });

        // 纹理（P1 还没用到，但渲染器需要兜底纹理；环境贴图留给 P5）
        textures = await AP3.Render.Textures.load(gl, C.textures, C.envFaces);

        scene = buildScene();
        camera = SceneNS.Camera(C.scene.camera);
        camera.setAspect(canvas.width / canvas.height);
        renderer = AP3.Render.Renderer(gl, { scene, camera, state, textures });
        picker = AP3.Render.Picker(gl, { scene, camera });

        applyShadingModel("phong");
        applyUrlParams();
        if (!state.ui.editObjectId && scene.objects.length) {
            state.ui.editObjectId = scene.objects[0].id;
        }
        buildPanel();
        buildHelp();
        bindInput();
        // 左键单击（没拖动）→ 颜色编码拾取
        AP3.App.onClick = (x, y) => {
            if (!picker) return;
            selectObject(picker.pick(x, y, canvas));
        };
        updateHud();

        last = performance.now();
        requestAnimationFrame(frame);

        console.log("AP3 P2 就绪", {
            objects: scene.objects.length,
            lights: scene.lights.length,
            textures: textures.keys().length,
            assets: AP3.Core.Assets ? AP3.Core.Assets.mode() : "-"
        });
    }

    // ---------------------------------------------------------------- 对外接口
    // 调试 / 自动化截图用；现场抽问时也能通过控制台解释每一处
    AP3.App.ready = () => Promise.resolve({ ok: !!renderer, objects: scene ? scene.objects.length : 0 });
    AP3.App.setComponents = setComponents;
    AP3.App.setShading = applyShadingModel;
    AP3.App.camera = () => camera;
    AP3.App.scene = () => scene;
    AP3.App.renderer = () => renderer;
    AP3.App.stats = () => renderer && renderer.stats;
    AP3.App.selected = () => {
        if (!scene) return null;
        return scene.get(state.pick.selectedId);
    };
    AP3.App.pick = (x, y) => (picker ? picker.pick(x, y, canvas) : null);
    AP3.App.select = id => {
        if (!scene) return null;
        selectObject(id ? scene.get(id) : null);
        return state.pick.selectedId;
    };

    window.addEventListener("DOMContentLoaded", main);
})();
