@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0.."

echo [Smart Belt] Cai dat thu vien Node.js, .env va AI...
where node >nul 2>&1 || (echo [LOI] Chua cai Node.js 18+: https://nodejs.org & pause & exit /b 1)
call npm install || (echo [LOI] npm install that bai! & pause & exit /b 1)

net session >nul 2>&1
if not errorlevel 1 (
    for %%P in (1883 4000 5173) do (
        netsh advfirewall firewall delete rule name="SmartBelt %%P" >nul 2>&1
        netsh advfirewall firewall add rule name="SmartBelt %%P" dir=in action=allow protocol=TCP localport=%%P profile=any >nul 2>&1
    )
    echo [OK] Da mo Windows Firewall cong 1883, 4000, 5173.
) else (
    echo [GOI Y] Neu ESP32 khong gui duoc qua Hotspot, hay chay file nay bang "Run as administrator" de mo Firewall.
)
echo [OK] Hoan tat cai dat! Chay 02-khoi-dong.bat de mo he thong.
pause
