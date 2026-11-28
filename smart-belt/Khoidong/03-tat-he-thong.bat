@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0.."

where docker >nul 2>&1 && docker compose down >nul 2>&1
taskkill /IM mosquitto.exe /F >nul 2>&1

for %%P in (1883 4000 5173 8000) do (
    for /f "tokens=5" %%A in ('netstat -ano ^| findstr "LISTENING" ^| findstr ":%%P "') do (
        if not "%%A"=="0" taskkill /PID %%A /T /F >nul 2>&1
    )
)
echo [OK] Da tat toan bo dich vu Smart Belt.
pause
