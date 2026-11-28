@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0.."

if not exist "node_modules" (
    echo [LOI] Chua cai dat! Chay 01-cai-dat.bat truoc.
    pause
    exit /b 1
)

ipconfig | findstr /C:"192.168.137.1" >nul 2>&1
if errorlevel 1 (
    echo [CANH BAO] Chua thay Hotspot 192.168.137.1. Hay bat Mobile Hotspot ^(2.4 GHz^) neu dung ESP32.
) else (
    echo [OK] Hotspot san sang tai 192.168.137.1
)

echo [Smart Belt] Dang khoi dong MQTT (1883), Backend (4000), Web (5173) va AI (8000)...
start "" /b cmd /c "timeout /t 4 /nobreak >nul && start http://localhost:5173"
call npm run dev
