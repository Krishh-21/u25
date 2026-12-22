@echo off
setlocal
cd /d "%~dp0"
if /i "%NODE_ENV%"=="production" goto production
set "NODE_ENV=development"
set "FEATFOLK_DEMO=1"
set "FEATFOLK_DB="
set "PUBLIC_ORIGIN="
set "FEATFOLK_PROXY="
set "FEATFOLK_PAYMENTS="
set "FEATFOLK_INITIALIZE="
set "PORT=4173"
where.exe node.exe >nul 2>&1
if errorlevel 1 goto neednode
node -e "const [major,minor] = process.versions.node.split('.').map(Number); process.exit(major>24 || (major===24 && minor>=11) ? 0 : 1)"
if errorlevel 1 goto neednode
if not exist "node_modules\" (
  echo Installing Featfolk dependencies with npm...
  call npm.cmd ci --ignore-scripts --no-fund --no-audit
  if errorlevel 1 goto failed
)
if not exist "dist\index.html" (
  call npm.cmd run build
  if errorlevel 1 goto failed
)
if /i "%~1"=="rehearse" goto rehearse
if /i "%~1"=="youtube" goto youtube
if "%~1"=="" if exist ".env.youtube" goto together
:practice
echo Open the local address printed below in your browser. Press Ctrl+C to stop.
call npm.cmd start
if errorlevel 1 goto failed
exit /b 0
:rehearse
set "PORT=4174"
set "FEATFOLK_DEMO=0"
call npm.cmd run rehearse
if errorlevel 1 goto failed
exit /b 0
:together
call npm.cmd run --silent youtube
if "%errorlevel%"=="2" goto practice
if errorlevel 1 goto failed
exit /b 0
:youtube
call npm.cmd run --silent youtube
if "%errorlevel%"=="2" goto youtubekeys
if errorlevel 1 goto failed
exit /b 0
:youtubekeys
echo Paste both values into the file that opens and save it. Then run this shortcut again.
start "" notepad.exe "%~dp0.env.youtube"
pause
exit /b 0
:production
echo This shortcut is for local practice only. Use a fresh terminal outside the production service.
pause
exit /b 1
:neednode
echo Install Node.js 24.11 or newer with npm, then try again.
pause
exit /b 1
:failed
echo Featfolk could not start. Check the message above. If a copy is already running, open its address.
pause
exit /b 1
