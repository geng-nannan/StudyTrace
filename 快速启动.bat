@echo off
chcp 65001 >nul 2>nul
title StudyTrace - Quick Launch
setlocal enabledelayedexpansion

set "ROOT=%~dp0"
cd /d "%ROOT%"

echo ============================================
echo   StudyTrace AI Launcher
echo ============================================
echo.

:: Check if backend .env exists
if not exist "%ROOT%backend\.env" (
    echo   [!] backend\.env not found!
    echo   Copy backend\.env.example to backend\.env first
    echo.
    echo   Command: copy backend\.env.example backend\.env
    echo   Then edit backend\.env to add your DeepSeek API Key
    echo.
    pause
    exit /b 1
)

echo [1/3] Checking port availability...
:: ST-AUD-016: never end processes by port - report and exit instead.
:: The trailing space anchors the full port number (so ":30010" is not matched).
for %%P in (3001 3000) do (
    set "PORT_PID="
    for /f "tokens=5" %%a in ('netstat -ano ^| findstr /r /c:"LISTENING" ^| findstr /r /c:":%%P "') do set "PORT_PID=%%a"
    if defined PORT_PID (
        echo     [ERROR] Port %%P is already in use ^(PID: !PORT_PID!^) - StudyTrace was not started.
        echo             This script will not end that process ^(ST-AUD-016^).
        echo             If it is a leftover StudyTrace service, close the windows titled
        echo             StudyTrace-Backend / StudyTrace-Frontend and run this script again.
        echo.
        pause
        exit /b 1
    )
)

:: Backend
echo [2/3] Starting backend AI service (port 3001)...
start "StudyTrace-Backend" cmd /c "cd /d "%ROOT%backend" && node src/index.js"
timeout /t 3 /nobreak >nul
echo [OK] Backend started on port 3001

:: Frontend
echo [3/3] Starting frontend UI (port 3000)...
start "StudyTrace-Frontend" cmd /c "cd /d "%ROOT%frontend" && npx vite --port 3000"
timeout /t 3 /nobreak >nul
echo [OK] Frontend started on port 3000

echo.
start http://127.0.0.1:3000
echo ============================================
echo   All done! Opening browser...
echo   URL: http://127.0.0.1:3000
echo ============================================
echo.
echo Press any key to close this window (services keep running)
pause >nul
