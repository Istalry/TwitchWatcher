@echo off
echo ==========================================
echo      TwitchWatcher Build System
echo ==========================================

echo [1/6] Building Client...
cd client
call npm run build
if %errorlevel% neq 0 (
    echo Client build failed!
    pause
    exit /b %errorlevel%
)
cd ..

echo [2/6] Deploying Client to Server...
if exist "server\public" rmdir /s /q "server\public"
mkdir "server\public"
xcopy /E /I /Y "client\dist" "server\public"
if %errorlevel% neq 0 (
    echo Failed to copy client files!
    pause
    exit /b %errorlevel%
)

echo [3/6] Bundling Server (typecheck + esbuild)...
cd server
call npm run build
if %errorlevel% neq 0 (
    echo Server build failed!
    pause
    exit /b %errorlevel%
)

rem The icon is injected into pkg's cached Node binary, so it has to happen BEFORE packaging.
echo [4/6] Injecting Application Icon...
call npm run icon
if %errorlevel% neq 0 (
    echo Icon injection failed!
    pause
    exit /b %errorlevel%
)

echo [5/6] Generating Executable (pkg, Node 22)...
call npm run package
if %errorlevel% neq 0 (
    echo Packaging failed!
    pause
    exit /b %errorlevel%
)

for /f "delims=" %%v in ('node -p "require('./package.json').version"') do set "APP_VERSION=%%v"
cd ..

echo [6/6] Building Installer (Inno Setup, optional)...
set "ISCC="
if exist "%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe" set "ISCC=%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe"
if exist "%ProgramFiles%\Inno Setup 6\ISCC.exe" set "ISCC=%ProgramFiles%\Inno Setup 6\ISCC.exe"
if exist "%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe" set "ISCC=%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe"
if not defined ISCC for %%i in (ISCC.exe) do if not "%%~$PATH:i"=="" set "ISCC=%%~$PATH:i"
if not defined ISCC (
    echo Inno Setup 6 not found: installer skipped. Install it with: winget install JRSoftware.InnoSetup
    goto done
)
"%ISCC%" /Q "/DAppVersion=%APP_VERSION%" installer\TwitchWatcher.iss
if %errorlevel% neq 0 (
    echo Installer build failed!
    pause
    exit /b %errorlevel%
)
echo Installer located in: server\dist\TwitchWatcher-v%APP_VERSION%-setup.exe

:done
echo ==========================================
echo        BUILD SUCCESSFUL
echo ==========================================
echo Executable located in: server\dist\TwitchWatcher.exe
echo Data files live in %%APPDATA%%\TwitchWatcher (or next to the exe when portable.txt exists).
pause
