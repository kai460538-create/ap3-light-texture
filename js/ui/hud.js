// hud.js — 左上角状态栏（键值对形式，便于一眼看出当前渲染状态）
// 用法：const hud = AP3.UI.HUD.create('#hud');
//       hud.update([{k:'帧率', v:'60.0'}, ...], {title:'渲染状态'})

"use strict";
window.AP3 = window.AP3 || {};
AP3.UI = AP3.UI || {};

AP3.UI.HUD = (function () {

    function esc(s) {
        return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
    }

    function create(elOrSelector) {
        const el = typeof elOrSelector === "string"
            ? document.querySelector(elOrSelector) : elOrSelector;

        return {
            el,
            /** rows: [{k, v, cls}]；cls 可为 '' | 'ok' | 'bad' | 'v' */
            update(rows, opt) {
                const o = opt || {};
                const head = o.title
                    ? `<div style="color:#a9c0f0;font-weight:600;letter-spacing:1px;margin-bottom:5px">${esc(o.title)}</div>`
                    : "";
                const body = rows.map(r =>
                    `<div><span class="k">${esc(r.k)}</span>
                     <span class="${r.cls || "v"}" style="float:right">${esc(r.v)}</span></div>`
                ).join("");
                el.innerHTML = head + body;
            },
            /** 追加一段自由 HTML（调试时用） */
            raw(html) { el.innerHTML = html; }
        };
    }

    return { create };
})();
