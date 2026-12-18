@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion

title 英雄联盟 5v5 单机版 - Windows 一键编译打包 (.exe)
cd /d "%~dp0"

echo ============================================================
echo   英雄联盟 · 单机 5v5 峡谷复刻版 - Windows 一键编译 .exe
echo ============================================================
echo.

:: 1. 检查 Node.js 与 npm
where node >nul 2>&1
if errorlevel 1 (
    echo [错误] 未检测到 Node.js，请先安装 Node.js 20+：https://nodejs.org/
    pause
    exit /b 1
)
for /f "delims=" %%v in ('node -v') do set NODE_VER=%%v
echo [1/5] 检测到 Node.js %NODE_VER%

:: 2. 检查并安装依赖
if not exist "node_modules\electron-builder" (
    echo [2/5] 正在安装项目与 Electron 打包依赖（首次运行约需 1-3 分钟）...
    if "%ELECTRON_MIRROR%"=="" (
        set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
    )
    if "%ELECTRON_BUILDER_BINARIES_MIRROR%"=="" (
        set ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
    )
    call npm install
    if errorlevel 1 (
        echo [错误] npm install 失败，请检查网络或代理设置。
        pause
        exit /b 1
    )
) else (
    echo [2/5] 依赖已就绪，跳过 npm install
)

:: 3. 确保 21 个 .glb 模型与桌面图标存在
if not exist "public\models\champions\yasuo.glb" (
    echo [3/5] 正在生成 21 个高精度 .glb 3D 模型...
    call npm run generate:models
    if errorlevel 1 (
        echo [错误] 生成 .glb 模型失败。
        pause
        exit /b 1
    )
)
if not exist "build\icon.png" (
    echo [3/5] 正在生成桌面图标 build\icon.png...
    call npm run generate:icon
)
echo [3/5] 3D 模型与图标资产检查通过

:: 4. 编译 TypeScript 与 Vite 生产包
echo [4/5] 正在执行类型检查与前端构建 (npm run build)...
call npm run build
if errorlevel 1 (
    echo [错误] 编译失败，请查看上方报错信息。
    pause
    exit /b 1
)

:: 5. 使用 electron-builder 打包 Windows 可执行 .exe
echo [5/5] 正在打包 Windows 可执行 .exe（绿色便携版 + 安装包）...
if "%ELECTRON_MIRROR%"=="" (
    set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
)
if "%ELECTRON_BUILDER_BINARIES_MIRROR%"=="" (
    set ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
)

if /i "%~1"=="portable" (
    call npx electron-builder --win portable
) else (
    call npx electron-builder --win
)

if errorlevel 1 (
    echo [错误] Electron 打包失败。
    pause
    exit /b 1
)

echo.
echo ============================================================
echo   打包成功！生成的 Windows 可执行文件位于 release\ 目录：
echo ============================================================
dir /b release\*.exe 2>nul
echo.

if exist "release" (
    explorer "%~dp0release"
)
pause
exit /b 0
