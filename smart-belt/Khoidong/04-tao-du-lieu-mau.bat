@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0.."

set /p CONFIRM="Xoa du lieu cu va tao lai du lieu mau BELT-000001? (Y/N): "
if /i not "%CONFIRM%"=="Y" exit /b 0
call npm run seed
pause
