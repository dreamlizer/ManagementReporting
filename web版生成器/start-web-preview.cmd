@echo off
setlocal
chcp 65001 >nul
title Financial Reporting Workbench
set "ROOT_DIR=%~dp0"
powershell -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%ROOT_DIR%start-dev.ps1"
endlocal
