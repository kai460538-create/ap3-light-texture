// panel.js — 声明式参数面板
// 用法：面板不关心业务，只负责"造控件 + 回填数值"：
//   const panel = AP3.UI.Panel.create('#panelBody');
//   panel.section('光照');
//   panel.slider({label:'曝光', min:0.3, max:2, step:0.01, get:()=>state.lighting.exposure,
//                 set:v=>state.lighting.exposure=v});
//   panel.refresh();        // 键盘/拾取等外部改动后回填所有控件
//
// 关键设计：每个控件都自带 get/set 闭包，而不是把数值存进控件。
//   * 数值的单一真源仍在外部的 state / material 上，面板只是"视图"；
//   * 换一个编辑对象（比如拾取了另一个物体）时，只要 refresh() 就能让所有滑条指向新数据，
//     不用销毁重建控件，也不会出现"面板显示的和实际渲染的不一致"。

"use strict";
window.AP3 = window.AP3 || {};
AP3.UI = AP3.UI || {};

AP3.UI.Panel = (function () {

    const el = (tag, cls, html) => {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (html !== undefined) e.innerHTML = html;
        return e;
    };

    const fmt = (v, digits) => {
        const d = digits === undefined ? 2 : digits;
        return (Math.abs(v) < 1e-9 ? 0 : v).toFixed(d);
    };

    const rgbToHex = (c) => "#" + c.map(v =>
        Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0")).join("");
    const hexToRgb = (h) => {
        const n = parseInt(h.slice(1), 16);
        return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
    };

    function create(container) {
        const root = (typeof container === "string") ? document.querySelector(container) : container;
        const syncers = [];          // 所有控件的回填函数
        const disposers = [];        // 重建区块时要清理的监听
        let currentSection = null;

        const api = {
            root,

            /** 开一个新区块，返回该区块的容器（控件会追加进去） */
            section(title, hint) {
                const sec = el("div", "section");
                if (title) {
                    const head = el("div", "head", `<span>${title}</span>` +
                        (hint ? `<span style="color:#6f86ab;letter-spacing:0;text-transform:none">${hint}</span>` : ""));
                    sec.appendChild(head);
                }
                root.appendChild(sec);
                currentSection = sec;
                return sec;
            },

            note(text) {
                const p = el("div", "hint", text);
                (currentSection || root).appendChild(p);
                return p;
            },

            /**
             * 滑条
             * @param {object} o {label, min, max, step, digits, unit, get, set, disabled}
             */
            slider(o) {
                const row = el("div", "row");
                row.appendChild(el("label", "", o.label));
                const val = el("span", "val");
                row.appendChild(val);

                const input = el("input");
                input.type = "range";
                input.min = o.min; input.max = o.max;
                input.step = o.step !== undefined ? o.step : 0.01;
                if (o.disabled) input.disabled = true;

                const digits = o.digits !== undefined ? o.digits : 2;
                const unit = o.unit || "";

                function render(v) {
                    val.textContent = fmt(v, digits) + unit;
                    if (input.value !== String(v)) input.value = v;
                }

                input.addEventListener("input", () => {
                    const v = parseFloat(input.value);
                    o.set(v);
                    render(v);
                });

                (currentSection || root).appendChild(row);
                (currentSection || root).appendChild(input);

                const sync = () => {
                    const v = o.get();
                    render(v);
                    if (o.disabled) input.disabled = true;
                };
                syncers.push(sync);
                sync();
                return { input, sync, setDisabled(d) { input.disabled = !!d; } };
            },

            /** 勾选框 {label, get, set, tag} */
            toggle(o) {
                const lab = el("label", "chk");
                lab.innerHTML = `<input type="checkbox"><span>${o.label}</span>` +
                    (o.tag ? `<span class="tag">${o.tag}</span>` : "");
                const input = lab.querySelector("input");
                input.checked = !!o.get();
                input.addEventListener("change", () => o.set(input.checked));
                (currentSection || root).appendChild(lab);

                const sync = () => { input.checked = !!o.get(); };
                syncers.push(sync);
                return { input, sync };
            },

            /** 单选按钮组 {label, options:[{value,label,desc}], get, set} */
            radio(o) {
                if (o.label) {
                    const row = el("div", "row");
                    row.appendChild(el("label", "", o.label));
                    (currentSection || root).appendChild(row);
                }
                const wrap = el("div", "btn-group");
                const buttons = [];
                o.options.forEach(opt => {
                    const b = el("button", "btn", opt.label);
                    b.title = opt.desc || "";
                    b.addEventListener("click", () => {
                        o.set(opt.value);
                        sync();
                        if (o.onChange) o.onChange(opt.value);
                    });
                    wrap.appendChild(b);
                    buttons.push({ el: b, value: opt.value });
                });
                (currentSection || root).appendChild(wrap);

                const sync = () => {
                    const cur = o.get();
                    buttons.forEach(b => b.el.classList.toggle("active", b.value === cur));
                };
                syncers.push(sync);
                sync();
                return { sync };
            },

            /** 下拉框 {label, options:[{value,label}], get, set, onChange} */
            select(o) {
                const row = el("div", "row");
                row.appendChild(el("label", "", o.label));
                (currentSection || root).appendChild(row);

                const sel = el("select", "sel");
                o.options.forEach(op => {
                    const option = el("option");
                    option.value = String(op.value);
                    option.textContent = op.label;
                    sel.appendChild(option);
                });
                sel.addEventListener("change", () => {
                    o.set(sel.value);
                    if (o.onChange) o.onChange(sel.value);
                });
                (currentSection || root).appendChild(sel);

                const sync = () => {
                    const cur = String(o.get());
                    if (sel.value !== cur) sel.value = cur;
                };
                syncers.push(sync);
                sync();
                return { sel, sync };
            },

            /** 颜色选择 {label, get()→[r,g,b], set([r,g,b])} */
            color(o) {
                const row = el("div", "row");
                row.appendChild(el("label", "", o.label));
                const input = el("input");
                input.type = "color";
                input.className = "color";
                row.appendChild(input);
                (currentSection || root).appendChild(row);

                input.addEventListener("input", () => o.set(hexToRgb(input.value)));

                const sync = () => {
                    const hex = rgbToHex(o.get());
                    if (input.value !== hex) input.value = hex;
                };
                syncers.push(sync);
                sync();
                return { input, sync };
            },

            /** 只读文本行 {label, get()→string}，用于显示"当前选中"这类派生信息 */
            value(o) {
                const row = el("div", "row");
                row.appendChild(el("label", "", o.label));
                const val = el("span", "val");
                row.appendChild(val);
                (currentSection || root).appendChild(row);

                const sync = () => { val.textContent = o.get(); };
                syncers.push(sync);
                sync();
                return { val, sync };
            },

            /** 按钮 {label, onClick, active?} */
            button(o) {
                const b = el("button", "btn", o.label);
                b.addEventListener("click", () => {
                    if (o.onClick) o.onClick();
                    if (o.active) b.classList.toggle("active", !!o.active());
                });
                (currentSection || root).appendChild(b);
                return { el: b };
            },

            /** 回填全部控件（外部状态变了就调一次） */
            refresh() { syncers.forEach(f => f()); },

            /** 清空面板（重建区块时用） */
            clear() {
                disposers.forEach(f => f());
                disposers.length = 0;
                syncers.length = 0;
                currentSection = null;
                root.innerHTML = "";
            }
        };

        return api;
    }

    return { create };
})();
