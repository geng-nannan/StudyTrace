@echo off
chcp 65001 >nul
title StudyTrace - 智学笔记
setlocal enabledelayedexpansion

set "ROOT=%~dp0"

echo ============================================
echo   StudyTrace 智学笔记
echo   知识整理与错题复习工具
echo ============================================
echo.

:: 检查 Node.js（README 要求 18+）
node --version >nul 2>&1
if %errorlevel% neq 0 (
    echo [错误] 未检测到 Node.js，请先安装 Node.js 18+
    echo 下载地址：https://nodejs.org/
    pause
    exit /b 1
)
for /f "tokens=*" %%i in ('node --version') do set NODE_VER=%%i
echo [OK] Node.js 已就绪 (!NODE_VER!)

:: 切换到脚本所在目录
cd /d "%ROOT%"

:: 检查后端 .env 配置
if not exist "backend\.env" (
    if exist "backend\.env.example" (
        echo [!] 未找到 backend\.env，自动从 .env.example 创建...
        copy "backend\.env.example" "backend\.env" >nul
        echo [OK] 已创建 backend\.env，如需 AI 功能请编辑并填入 DEEPSEEK_API_KEY
    )
)

:: 安装依赖
echo.
echo [*] 正在安装依赖（首次运行约需1-2分钟）...
echo.

echo --- 安装根目录依赖 ---
cd /d "%ROOT%"
call npm install --no-audit --no-fund

echo --- 安装前端依赖 ---
cd /d "%ROOT%frontend"
call npm install --no-audit --no-fund

echo --- 安装后端依赖 ---
cd /d "%ROOT%backend"
call npm install --no-audit --no-fund

:: 回到根目录
cd /d "%ROOT%"

echo.
echo ============================================
echo   启动服务
echo   前端: http://127.0.0.1:3000
echo   后端: http://127.0.0.1:3001
echo ============================================
echo.

:: 杀掉可能占用端口的旧进程
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3001.*LISTENING" 2^>nul') do taskkill /F /PID %%a >nul 2>&1
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3000.*LISTENING" 2^>nul') do taskkill /F /PID %%a >nul 2>&1

:: 启动后端
start "StudyTrace-Backend" cmd /c "cd /d "%ROOT%backend" && node src/index.js"
echo [OK] 后端启动中 (端口 3001)...

:: 等后端起来
timeout /t 2 >nul

:: 启动前端
start "StudyTrace-Frontend" cmd /c "cd /d "%ROOT%frontend" && npx vite --port 3000"
echo [OK] 前端启动中 (端口 3000)...

timeout /t 3 >nul
start http://127.0.0.1:3000
echo [OK] 浏览器即将打开！

echo.
echo 按任意键退出此窗口（服务会继续运行）
pause >nul
