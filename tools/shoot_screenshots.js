// shoot_screenshots.js — 单浏览器会话批量重拍正式截图（CDP）
// 用法：node tools/shoot_screenshots.js
// 全部走 SwiftShader + quality=high，保证任何机器上出图观感一致、可复现。
"use strict";
const { spawn } = require("child_process");
const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = 9223;
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const BASE = "http://127.0.0.1:8123/index.html?v=98";
const OUT = path.join(__dirname, "..", "screenshots");
const USERDIR = require("os").tmpdir() + "\\ap3_shoot_" + Date.now();

const sleep = ms => new Promise(r => setTimeout(r, ms));
function getJson(p) {
    return new Promise((resolve, reject) => {
        http.get({ host: "127.0.0.1", port: PORT, path: p }, res => {
            let d = "";
            res.on("data", c => d += c);
            res.on("end", () => resolve(JSON.parse(d)));
        }).on("error", reject);
    });
}

// [文件名, 额外查询串, 视口尺寸（默认 1280x800）]
const SHOTS = [
    ["hero_full.png", "ui=scene"],
    ["lamp_close.png", "ui=scene&cam=30,30,4.5&target=-3.3,0.4,2.5"],
    ["light_full.png", "ui=scene"],
    ["light_ambient.png", "ui=scene&comp=ambient"],
    ["light_diffuse.png", "ui=scene&comp=diffuse"],
    ["light_spec.png", "ui=scene&comp=specular"],
    ["shadow_on.png", "ui=scene"],
    ["shadow_off.png", "ui=scene&shadow=0"],
    ["depth_map.png", "depthmap=1"],
    ["pick_ring.png", "ui=scene&select=gold_ring"],
    ["pick_wood.png", "ui=scene&select=wood_box"],
    ["pick_mirror.png", "ui=scene&select=mirror_ball"],
    ["point_shadow_on.png", "ui=scene"],
    ["point_shadow_off.png", "ui=scene&pshadow=0"],
    ["env_on.png", "ui=scene"],
    ["env_off.png", "ui=scene&envg=0"],
    ["e1_off.png", "ui=scene&surface=off"],
    ["e1_normal.png", "ui=scene&surface=normal"],
    ["e1_bump.png", "ui=scene&surface=bump"],
    ["e3_blinntoon.png", "ui=scene&cmp=blinnToon"],
    ["e3_phongblinn.png", "ui=scene&cmp=phongBlinn"],
    ["panel_full.png", ""]
];

const chrome = spawn(CHROME, [
    "--headless=new",
    "--remote-debugging-port=" + PORT,
    "--user-data-dir=" + USERDIR,
    "--window-size=1280,800",
    "--no-first-run",
    "--no-default-browser-check",
    "--use-angle=swiftshader",
    BASE + "&quality=high"
]);
chrome.on("exit", c => process.exit(c));

(async () => {
    for (let i = 0; i < 40; i++) {
        try { await getJson("/json/version"); break; } catch (e) { await sleep(250); }
    }
    const page = (await getJson("/json/list")).find(t => t.type === "page");
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise(r => ws.onopen = r);

    let msgId = 0;
    const pending = new Map();
    ws.onmessage = ev => {
        const m = JSON.parse(ev.data);
        if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    };
    const send = (method, params) => new Promise(resolve => {
        const id = ++msgId;
        pending.set(id, resolve);
        ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    async function evalJs(expr) {
        const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true });
        return r.result && r.result.result ? r.result.result.value : undefined;
    }

    await send("Page.enable");
    await send("Runtime.enable");

    for (const [file, qs] of SHOTS) {
        const url = BASE + "&quality=high&" + qs;
        await send("Page.navigate", { url });
        // 轮询等渲染器就绪，最多 10 秒
        for (let i = 0; i < 20; i++) {
            const ok = await evalJs(
                "typeof AP3!=='undefined' && AP3.App && typeof AP3.App.renderer==='function' && !!AP3.App.renderer()");
            if (ok) break;
            await sleep(500);
        }
        await sleep(2500);   // 等阴影/纹理稳定
        const shot = await send("Page.captureScreenshot", { format: "png" });
        const buf = Buffer.from(shot.result.data, "base64");
        fs.writeFileSync(path.join(OUT, file), buf);
        console.log("✓", file, buf.length + " bytes");
    }

    ws.close();
    chrome.kill();
    process.exit(0);
})().catch(e => { console.error(e); chrome.kill(); process.exit(1); });
