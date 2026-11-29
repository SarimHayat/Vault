@echo off
setlocal
title ReelVault
cd /d "%~dp0"

echo ==========================================
echo   ReelVault - starting up
echo ==========================================
echo.

:: --- Node.js is required ---
where node >nul 2>nul
if errorlevel 1 goto no_node

:: --- FFmpeg is required for merging/converting (warn only) ---
where ffmpeg >nul 2>nul
if errorlevel 1 (
    echo [WARNING] ffmpeg not found in PATH. Downloads that need merging or
    echo           conversion will fail. Install it with: winget install ffmpeg
    echo.
)

:: --- Python is required to run the yt-dlp engine ---
:: Test that it actually runs (the Microsoft Store "python" shortcut doesn't count)
python --version >nul 2>nul
if not errorlevel 1 goto python_ok
py --version >nul 2>nul
if not errorlevel 1 (
    set "PYTHON_BIN=py"
    goto python_ok
)
goto no_python
:python_ok

:: --- First run: install dependencies ---
if not exist "node_modules" (
    echo Installing dependencies, this only happens once...
    call npm install
    if errorlevel 1 goto install_failed
    echo.
)

:: --- Open the browser after a few seconds ---
start "" cmd /c "timeout /t 6 /nobreak >nul & start http://127.0.0.1:3000"

echo Starting server on http://127.0.0.1:3000
echo Close this window or press Ctrl+C to stop ReelVault.
echo.
call npm run dev

echo.
echo Server stopped.
pause
exit /b 0

:no_node
echo [ERROR] Node.js is not installed or not in PATH.
echo Download it from https://nodejs.org (v22 or newer), then run this again.
echo.
pause
exit /b 1

:no_python
echo [ERROR] Python is not installed or not in PATH.
echo ReelVault's download engine needs it. Install Python 3 from python.org
echo and tick "Add python.exe to PATH" in the installer, then run this again.
echo.
pause
exit /b 1

:install_failed
echo.
echo [ERROR] npm install failed. Check the messages above.
pause
exit /b 1
