param(
    [switch]$PortableOnly,
    [switch]$SkipTests,
    [switch]$UseOfficialMirror
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "============================================================" -ForegroundColor Yellow
Write-Host "  英雄联盟 · 单机 5v5 峡谷复刻版 - Windows 一键编译 .exe" -ForegroundColor Yellow
Write-Host "============================================================" -ForegroundColor Yellow

# 1. Check Node.js
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Error "未检测到 Node.js，请先安装 Node.js 20+：https://nodejs.org/"
    exit 1
}
Write-Host "[1/5] Node.js: $(node -v)" -ForegroundColor Cyan

# Configure fast China mirror by default unless -UseOfficialMirror is passed
if (-not $UseOfficialMirror) {
    if (-not $env:ELECTRON_MIRROR) {
        $env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"
    }
    if (-not $env:ELECTRON_BUILDER_BINARIES_MIRROR) {
        $env:ELECTRON_BUILDER_BINARIES_MIRROR = "https://npmmirror.com/mirrors/electron-builder-binaries/"
    }
}

# 2. Install dependencies if needed
if (-not (Test-Path "node_modules\electron-builder")) {
    Write-Host "[2/5] 正在安装项目与 Electron 打包依赖..." -ForegroundColor Cyan
    npm install
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} else {
    Write-Host "[2/5] 依赖已就绪" -ForegroundColor Green
}

# 3. Verify .glb models and desktop icon
if (-not (Test-Path "public\models\champions\yasuo.glb")) {
    Write-Host "[3/5] 正在生成 21 个 .glb 3D 模型..." -ForegroundColor Cyan
    npm run generate:models
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
if (-not (Test-Path "build\icon.png")) {
    npm run generate:icon
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
Write-Host "[3/5] 3D 模型与图标资产就绪" -ForegroundColor Green

# 4. Run tests (optional) + TypeScript & Vite build
if (-not $SkipTests) {
    Write-Host "[4/5] 正在运行单元测试与生产编译..." -ForegroundColor Cyan
    npm test
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} else {
    Write-Host "[4/5] 正在执行生产编译 (跳过测试)..." -ForegroundColor Cyan
}
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 5. Package Windows .exe via electron-builder
Write-Host "[5/5] 正在打包 Windows 可执行 .exe..." -ForegroundColor Cyan
if ($PortableOnly) {
    npx electron-builder --win portable
} else {
    npx electron-builder --win
}
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host ""
Write-Host "打包完成！生成的可执行文件：" -ForegroundColor Green
Get-ChildItem -Path "release" -Filter "*.exe" | ForEach-Object {
    $mb = [math]::Round($_.Length / 1MB, 1)
    Write-Host "  -> $($_.FullName) ($mb MB)" -ForegroundColor Yellow
}
