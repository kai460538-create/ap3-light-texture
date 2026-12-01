// perf_probe.js — 通过 CDP 在真实 GPU 上测各 URL 参数组合的真实帧率
// 用法：node tools/perf_probe.js
"use strict";
const { spawn } = require("child_process");
const http = require("http");

const PORT = 9222;
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const BASE = "http://127.0.0.1:8123/index.html?v=91";
const USERDIR = require("os").tmpdir() + "\\ap3_perf_" + Date.now();

const sleep = ms => new Promise(r => setTimeout(r, ms));
function getJson(path) {
    return new Promise((resolve, reject) => {
        http.get({ host: "127.0.0.1", port: PORT, path }, res => {
            let d = "";
            res.on("data", c => d += c);
            res.on("end", () => resolve(JSON.parse(d)));
        }).on("error", reject);
    });
}

const args = process.argv.slice(2);
const headless = !args.includes("--visible");
const sizeArg = (() => {
    const i = args.indexOf("--size");
    return i >= 0 ? args[i + 1] : "1280,800";
})();
const chromeArgs = [
    headless ? "--headless=new" : "--new-window",
    "--remote-debugging-port=" + PORT,
    "--user-data-dir=" + USERDIR,
    "--window-size=" + sizeArg,
    "--no-first-run",
    "--no-default-browser-check",
    args.includes("--swift") ? "--use-angle=swiftshader" : "--use-angle=d3d11",
    BASE + "&ui=scene"
];
const chrome = spawn(CHROME, chromeArgs);
chrome.on("exit", c => process.exit(c));

(async () => {
    for (let i = 0; i < 40; i++) {
        try { await getJson("/json/version"); break; } catch (e) { await sleep(250); }
    }
    const list = await getJson("/json/list");
    const page = list.find(t => t.type === "page");
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise(r => ws.onopen = r);

    let msgId = 0;
    const pending = new Map();
    ws.onmessage = ev => {
        const m = JSON.parse(ev.data);
        if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
        if (m.method === "Runtime.exceptionThrown") {
            console.log("页面异常：", m.params.exceptionDetails.text,
                m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description);
        }
    };
    function send(method, params) {
        const id = ++msgId;
        return new Promise(resolve => {
            pending.set(id, resolve);
            ws.send(JSON.stringify({ id, method, params: params || {} }));
        });
    }
    async function evalJs(expr) {
        const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
        if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
        return r.result.result.value;
    }

    await send("Page.enable");
    await send("Runtime.enable");
    await sleep(2500);

    const renderer = await evalJs(`(function(){
        const c=document.createElement('canvas');
        const gl=c.getContext('webgl2');
        const d=gl.getExtension('WEBGL_debug_renderer_info');
        return gl.getParameter(d.UNMASKED_RENDERER_WEBGL);
    })()`);
    console.log("GPU 渲染器：", renderer);

    const variants = [
        ["默认（soft=1，9 采样）", ""],
        ["硬阴影（soft=0，1 采样）", "shsoft=0"],
        ["最柔（soft=2，25 采样）", "shsoft=2"],
        ["阴影图降到 1024", "shmap=1024"],
        ["关全部阴影", "shadow=0&pshadow=0"]
    ];
    for (const [name, qs] of variants) {
        await send("Page.navigate", { url: BASE + "&ui=scene&" + qs });
        // 轮询等页面就绪，最多 10 秒
        for (let i = 0; i < 20; i++) {
            const ready = await evalJs(`typeof AP3 !== 'undefined' && AP3.App && AP3.App.ready === true`);
            if (ready) break;
            await sleep(500);
        }
        await sleep(1500);
        const a = await evalJs(`({ms: AP3.App.renderer().stats.frameMs,
            size: [document.getElementById('glcanvas').width, document.getElementById('glcanvas').height],
            redraws: [AP3.App.renderer().stats.shadowRedraws, AP3.App.renderer().stats.pointRedraws]})`);
        // 页面内部没有直接暴露 fps 数值，用 rAF 自己测 1.5 秒
        const measured = await evalJs(`new Promise(res=>{
            let n=0; const t0=performance.now();
            function tick(){ n++; if(performance.now()-t0<1500) requestAnimationFrame(tick);
                else res(Math.round(n*1000/(performance.now()-t0)*10)/10); }
            requestAnimationFrame(tick);
        })`);
        console.log(name.padEnd(16), "帧率", String(measured).padStart(6), "fps；画布", a.size.join("x"),
            "；frameMs", Math.round(a.ms), "；阴影重绘", a.redraws.join("/"));
    }
    ws.close();
    chrome.kill();
    process.exit(0);
})().catch(e => { console.error(e); chrome.kill(); process.exit(1); });
