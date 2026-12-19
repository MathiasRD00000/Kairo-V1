@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 20.3 or newer is required. Install it from https://nodejs.org/
  pause
  exit /b 1
)
if not exist node_modules\express (
  echo Installing KAIRO dependencies...
  call npm.cmd install
  if errorlevel 1 (
    echo Dependency installation failed.
    pause
    exit /b 1
  )
)
echo Starting KAIRO...
echo When the server says it is online, open http://localhost:3000 in your browser.
echo Keep this window open while you use KAIRO. Press Ctrl+C to stop it.
node server.js
pause
