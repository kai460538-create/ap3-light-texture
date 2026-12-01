# serve.ps1 — 启动本地静态服务器（AP3 无构建步骤，任意静态服务器都能跑）
#
# 用法：
#   powershell -ExecutionPolicy Bypass -File tools\serve.ps1
#   powershell -ExecutionPolicy Bypass -File tools\serve.ps1 -Port 9000 -Open
#
# 说明：
#   * 必须用 HTTP 访问（file:// 直接双击打开会因跨域限制读不到纹理）；
#   * 有 Python 时用 python -m http.server；没有则回退到 Node（npx http-server）。

param(
    [int]$Port = 8123,
    [switch]$Open
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot          # tools 的上一级 = 项目根目录
$url  = "http://127.0.0.1:$Port/"

Write-Host ""
Write-Host "  AP3 · 光影展厅   本地服务器" -ForegroundColor Cyan
Write-Host "  目录: $root"
Write-Host "  地址: $url"
Write-Host "  停止: Ctrl + C"
Write-Host ""

if ($Open) { Start-Process $url }

$python = Get-Command python -ErrorAction SilentlyContinue
if ($python) {
    & $python.Source -m http.server $Port --bind 127.0.0.1 --directory $root
    exit $LASTEXITCODE
}

$node = Get-Command node -ErrorAction SilentlyContinue
if ($node) {
    Push-Location $root
    try { & node -e "const h=require('http'),f=require('fs'),p=require('path');const t={'.html':'text/html;charset=utf-8','.js':'text/javascript;charset=utf-8','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.glsl':'text/plain','.md':'text/markdown;charset=utf-8','.zip':'application/zip'};h.createServer((q,s)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';const fp=p.join(process.cwd(),u);f.readFile(fp,(e,d)=>{if(e){s.writeHead(404);s.end('404');return}s.writeHead(200,{'Content-Type':t[p.extname(fp).toLowerCase()]||'application/octet-stream'});s.end(d)})}).listen($Port,'127.0.0.1');console.log('Node 静态服务器已启动')" }
    finally { Pop-Location }
    exit 0
}

Write-Host "未找到 python 或 node，无法启动服务器。" -ForegroundColor Red
Write-Host "也可用 VSCode 的 Live Server 插件，或交给任意静态服务器托管本项目目录。"
