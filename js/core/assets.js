// assets.js — 资源路径解析（file:// 下自动切到内嵌 base64）
//
// 背景：直接用 file:// 打开 index.html 时，浏览器把本地图片当作"跨源资源"，
//       WebGL 的 texImage2D 会抛 SecurityError（image element contains cross-origin data）。
//       解决办法是可以起本地服务器（tools/serve.ps1），但交作业时更容易被双击打开，
//       所以这里在 file:// 下改用 assets-data.js 里的 data: URL —— data: URL 不会跨源。
//
// 用法：所有纹理路径都先过 AP3.Core.Assets.url(相对路径) 再交给加载器。
// 注意：AP3_ASSETS 由 assets-data.js 注入，而且可能比本文件**后**加载，
//       因此这里每次调用都现取 window.AP3_ASSETS，不在初始化时缓存引用。

"use strict";
window.AP3 = window.AP3 || {};
AP3.Core = AP3.Core || {};

AP3.Core.Assets = (function () {

    const isFile = (location.protocol === "file:");
    const q = new URLSearchParams(location.search);
    // 调试：?assets=embedded 可以强制走内嵌资源，方便在 http 下验证同一条路径
    const forceEmbedded = q.get("assets") === "embedded";

    function table() {
        return window.AP3_ASSETS || null;
    }

    function url(relPath) {
        if (!relPath) return relPath;
        const t = table();
        if ((isFile || forceEmbedded) && t && t[relPath]) return t[relPath];
        return relPath;
    }

    function has(relPath) {
        const t = table();
        return !!(t && t[relPath]);
    }

    /** 当前生效的资源模式，给 HUD / 控制台看 */
    function mode() {
        const t = table();
        if ((isFile || forceEmbedded) && t) return "内嵌 base64";
        if (isFile && !t) return "外链（file:// 不可用）";
        return "外链文件";
    }

    function stats() {
        const t = table();
        const keys = t ? Object.keys(t) : [];
        return {
            fileProtocol: isFile,
            embedded: !!t,
            count: keys.length,
            bytes: keys.reduce((n, k) => n + t[k].length, 0),
            mode: mode()
        };
    }

    return { url, has, mode, stats, isFileProtocol: isFile, isEmbedded: () => !!(table() && (isFile || forceEmbedded)) };
})();
