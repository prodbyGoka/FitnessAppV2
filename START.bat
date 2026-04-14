@echo off
echo.
echo  ╔══════════════════════════════════╗
echo  ║   FIT APP v2 — DEV SERVER       ║
echo  ╚══════════════════════════════════╝
echo.
where node >nul 2>nul
if %errorlevel% neq 0 (echo Node.js not installed! Get it at nodejs.org & pause & exit /b 1)
node dev-server.js
pause
