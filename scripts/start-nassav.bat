@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0\.."
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0dev-local.ps1" -UseWindowsTerminal %*
set "NASSAV_EXIT_CODE=%ERRORLEVEL%"
if not "%NASSAV_EXIT_CODE%"=="0" (
    echo.
    echo NASSAV startup failed. Review the error above.
    echo Press any key to close this window.
    pause >nul
)
endlocal & exit /b %NASSAV_EXIT_CODE%
