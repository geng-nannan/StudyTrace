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

echo [1/3] Cleaning old processes...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3001.*LISTENING" 2^>nul') do (
    echo     Killing old process PID: %%a
    taskkill /F /PID %%a >nul 2>&1
)
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3000.*LISTENING" 2^>nul') do (
    taskkill /F /PID %%a >nul 2>&1
)
timeout /t 1 /nobreak >nul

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
start http://localhost:3000
echo ============================================
echo   All done! Opening browser...
echo   URL: http://localhost:3000
echo ============================================
echo.
echo Press any key to close this window (services keep running)
pause >nul
