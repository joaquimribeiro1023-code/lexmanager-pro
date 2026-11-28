@echo off
setlocal
cd /d "%~dp0backend"
set "PORT=3002"
set "APP_PUBLIC_URL=http://localhost:3002"
echo [LEXMANAGER] Testando TypeScript...
call npm run typecheck
if errorlevel 1 (
  echo.
  echo [ERRO] O TypeScript encontrou erros. Corrija antes de iniciar.
  pause
  exit /b 1
)
echo.
echo [LEXMANAGER] Acesse: http://localhost:3002/api/v1/health
echo [LEXMANAGER] Login: http://localhost:3002/login.html
echo [LEXMANAGER] Para encerrar, pressione Ctrl+C.
call npm run dev
