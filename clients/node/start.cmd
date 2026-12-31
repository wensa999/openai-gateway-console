@echo off
setlocal
cd /d "%~dp0" || exit /b 1
set "NODE_EXE=runtime\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node.exe"
"%NODE_EXE%" -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22 || a===22 && b>=19 ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
  echo Node.js 22.19+ required. Extract the entire Windows ZIP or use Node.js 24 LTS.
  pause
  exit /b 1
)
if not exist "node_modules\undici\index.js" (
  echo Missing dependencies. Extract the entire Windows ZIP or run npm ci in the source folder.
  pause
  exit /b 1
)
if /i "%~1"=="--speedtest" goto speedtest
"%NODE_EXE%" start-relay.mjs
if errorlevel 1 (
  pause
  exit /b 1
)
exit /b 0
:speedtest
"%NODE_EXE%" bench.mjs https://llm.ws6.us.ci/v1 5 --relay --text
set "RC=%errorlevel%"
pause
exit /b %RC%
