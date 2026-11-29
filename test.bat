@echo off
setlocal
cd /d "%~dp0"
title StremioX - test runner

set "ORIG_APPDATA=%APPDATA%"
set "ORIG_LOCALAPPDATA=%LOCALAPPDATA%"
set "ORIG_USERPROFILE=%USERPROFILE%"
set "ORIG_TEMP=%TEMP%"
set "ORIG_TMP=%TMP%"
set "ORIG_APP_PATH=%APP_PATH%"

where pnpm >nul 2>nul
if errorlevel 1 (
  echo [ERREUR] pnpm introuvable dans le PATH.
  echo Installe pnpm puis relance ce fichier.
  pause
  goto :end
)

:menu
cls
echo ==========================================
echo  StremioX - test runner
echo ==========================================
echo.
echo  1. Tests rapides (build, typecheck, test)
echo  2. Validation runtime (webui + overlay, lance Stremio)
echo  3. Smoke CLI isole (themes + extensions + marketplace)
echo  4. Tout faire
echo  0. Quitter
echo.
echo Ce script ne modifie pas l'installation Stremio.
echo.
set "CHOICE="
set /p "CHOICE=Votre choix : "
if errorlevel 1 goto :end

if "%CHOICE%"=="1" goto :fast
if "%CHOICE%"=="2" goto :runtime
if "%CHOICE%"=="3" goto :smoke
if "%CHOICE%"=="4" goto :all
if "%CHOICE%"=="0" goto :end

echo [ERREUR] Choix invalide.
pause
goto :menu

:fast
call :run_fast
if errorlevel 1 goto :fail
echo [OK] Tests rapides termines.
goto :menu

:runtime
call :run_runtime
if errorlevel 1 goto :fail
echo [OK] Validation runtime terminee.
goto :menu

:smoke
call :run_smoke
if errorlevel 1 goto :fail
echo [OK] Smoke CLI isole termine.
goto :menu

:all
call :run_fast
if errorlevel 1 goto :fail
call :run_runtime
if errorlevel 1 goto :fail
call :run_smoke
if errorlevel 1 goto :fail
echo [OK] Tous les tests sont termines.
goto :menu

:run_fast
echo.
echo === pnpm build ===
call pnpm build
if errorlevel 1 exit /b 1
echo === pnpm typecheck ===
call pnpm typecheck
if errorlevel 1 exit /b 1
echo === pnpm test ===
call pnpm test
if errorlevel 1 exit /b 1
exit /b 0

:run_runtime
echo.
tasklist /FI "IMAGENAME eq stremio.exe" /FO CSV /NH | find /I "stremio.exe" >nul
if not errorlevel 1 (
  echo [ERREUR] Stremio est ouvert. Ferme-le puis relance l'option 2 ou 4.
  exit /b 1
)
echo === pnpm validate:webui ===
call pnpm validate:webui
if errorlevel 1 exit /b 1
echo === pnpm validate:overlay ===
call pnpm validate:overlay
if errorlevel 1 exit /b 1
exit /b 0

:run_smoke
echo.
echo === Smoke CLI isole ===
set "TESTROOT=%TEMP%\stremiox-bat-smoke"
if exist "%TESTROOT%" rmdir /s /q "%TESTROOT%"
set "APPDATA=%TESTROOT%\appdata"
set "LOCALAPPDATA=%TESTROOT%\localappdata"
set "USERPROFILE=%TESTROOT%\userprofile"
set "TEMP=%TESTROOT%\temp"
set "TMP=%TEMP%"
set "APP_PATH=%TESTROOT%\stremio.exe"
for %%D in ("%APPDATA%" "%LOCALAPPDATA%" "%USERPROFILE%" "%TEMP%") do mkdir "%%~D" 2>nul

node --import tsx packages\cli\src\index.ts themes list --json
if errorlevel 1 goto :smoke_fail
node --import tsx packages\cli\src\index.ts themes install examples\themes\violet-accent --shell-version 4.4.181 --ui-build d81e11 --json
if errorlevel 1 goto :smoke_fail
node --import tsx packages\cli\src\index.ts themes enable violet-accent --json
if errorlevel 1 goto :smoke_fail
node --import tsx packages\cli\src\index.ts themes disable violet-accent --json
if errorlevel 1 goto :smoke_fail
node --import tsx packages\cli\src\index.ts themes uninstall violet-accent --confirm --json
if errorlevel 1 goto :smoke_fail

node --import tsx packages\cli\src\index.ts extensions list --json
if errorlevel 1 goto :smoke_fail
node --import tsx packages\cli\src\index.ts extensions install examples\extensions\badge-note --shell-version 4.4.181 --ui-build d81e11 --json
if errorlevel 1 goto :smoke_fail
node --import tsx packages\cli\src\index.ts extensions enable badge-note --json
if errorlevel 1 goto :smoke_fail
node --import tsx packages\cli\src\index.ts extensions disable badge-note --json
if errorlevel 1 goto :smoke_fail
node --import tsx packages\cli\src\index.ts extensions uninstall badge-note --confirm --json
if errorlevel 1 goto :smoke_fail

echo === Smoke CLI marketplace isole ===
set "STREMIOX_SMOKE=1"
node tools\smoke-marketplace.mjs
if errorlevel 1 goto :smoke_fail
node --import tsx packages\cli\src\index.ts marketplace browse --json
if errorlevel 1 goto :smoke_fail
node --import tsx packages\cli\src\index.ts marketplace show violet-accent --json
if errorlevel 1 goto :smoke_fail
node --import tsx packages\cli\src\index.ts marketplace sources list --json
if errorlevel 1 goto :smoke_fail
node --import tsx packages\cli\src\index.ts marketplace sources refresh --json
if errorlevel 1 goto :smoke_fail
node --import tsx packages\cli\src\index.ts marketplace install violet-accent --version 1.0.0 --confirm --shell-version 4.4.181 --ui-build d81e11 --json
if errorlevel 1 goto :smoke_fail
node --import tsx packages\cli\src\index.ts marketplace update violet-accent --check --json
if errorlevel 1 goto :smoke_fail
node --import tsx packages\cli\src\index.ts marketplace update violet-accent --confirm --json
if errorlevel 1 goto :smoke_fail
node --import tsx packages\cli\src\index.ts marketplace remove violet-accent --confirm --json
if errorlevel 1 goto :smoke_fail
set "STREMIOX_SMOKE="

set "RC=0"
goto :smoke_end

:smoke_fail
echo [ERREUR] Le smoke CLI isole a echoue.
set "RC=1"

:smoke_end
set "APPDATA=%ORIG_APPDATA%"
set "LOCALAPPDATA=%ORIG_LOCALAPPDATA%"
set "USERPROFILE=%ORIG_USERPROFILE%"
set "TEMP=%ORIG_TEMP%"
set "TMP=%ORIG_TMP%"
set "APP_PATH=%ORIG_APP_PATH%"
set "STREMIOX_SMOKE="
if exist "%TESTROOT%" rmdir /s /q "%TESTROOT%"
exit /b %RC%

:fail
echo [ERREUR] Une commande a echoue.
pause
goto :menu

:end
endlocal