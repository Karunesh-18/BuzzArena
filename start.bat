@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto no_node
where npm >nul 2>nul
if errorlevel 1 goto no_node
node -e "const [a,b]=process.versions.node.split('.').map(Number);if(a<22||(a===22&&b<13)){console.error('Node.js 22.13+ required');process.exit(1)}"
if errorlevel 1 goto failed
if not exist node_modules\ (
  call npm ci --no-audit --no-fund
  if errorlevel 1 goto failed
)
call npm run build
if errorlevel 1 goto failed
echo Open the host URL printed below. Keep this window open.
call npm start
goto failed
:no_node
echo Install Node.js 22.13+ ^(Node 24 LTS recommended^) from https://nodejs.org then run again.
:failed
pause
