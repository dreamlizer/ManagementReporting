@echo off
setlocal
set "BASE=%~dp0"
set "PS=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if not exist "%PS%" set "PS=powershell.exe"

echo Building Shengtuo offline delivery package...
echo.
"%PS%" -NoProfile -ExecutionPolicy Bypass -File "%BASE%tools\build-offline-package.ps1"
set "EXITCODE=%ERRORLEVEL%"
echo.
if not "%EXITCODE%"=="0" (
  echo Build failed. Please send this window screenshot to the maintainer.
) else (
  echo Build finished.
  echo Please use the zip in the final delivery folder.
)
echo.
pause
exit /b %EXITCODE%
