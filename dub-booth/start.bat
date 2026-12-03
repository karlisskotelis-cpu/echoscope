@echo off
rem DUB BOOTH - double-click to play with YouTube & TikTok clips (Windows).
rem Serves this folder on http://localhost:8765/ (this computer only) and opens it in your browser.
rem Uses Python if it is installed, otherwise the bundled PowerShell server (serve.ps1).
rem The cartoon reels and your own video files also work by just opening index.html.
setlocal EnableExtensions
title DUB BOOTH - local server
rem pushd (not cd): from a network share (\\server\share\...) it maps a drive letter instead of failing
pushd "%~dp0" || goto :nofolder
if not exist "index.html" goto :notunzipped
if not exist "js\game.js" goto :notunzipped
set "PORT=8765"
set "URL=http://localhost:%PORT%/"

echo.
echo   DUB BOOTH - local server
echo   =======================
echo   Serving this folder at %URL% so YouTube and TikTok clips can play.
echo   (The cartoon reels and your own video files also work by just opening index.html.)
echo.

set "PS="
where powershell.exe >nul 2>&1
if not errorlevel 1 set "PS=powershell.exe"
if not defined PS goto :findpython

rem Is something already listening on the port?
"%PS%" -NoProfile -ExecutionPolicy Bypass -Command "$c = New-Object Net.Sockets.TcpClient; try { $c.Connect('127.0.0.1', %PORT%); exit 0 } catch { exit 1 } finally { $c.Close() }" >nul 2>&1
if errorlevel 1 goto :portfree
echo   Port %PORT% is already in use.
echo   If DUB BOOTH is already running in another window, just open %URL% in your browser.
echo   Otherwise close the program that uses port %PORT% and double-click start.bat again.
echo.
popd
pause
exit /b 1

:portfree
rem Open the browser as soon as the server answers (gives up after 30 seconds).
start "" /b "%PS%" -NoProfile -ExecutionPolicy Bypass -Command "for ($i = 0; $i -lt 120; $i++) { $c = New-Object Net.Sockets.TcpClient; try { $c.Connect('127.0.0.1', %PORT%); $c.Close(); Start-Process '%URL%'; exit 0 } catch { $c.Close(); Start-Sleep -Milliseconds 250 } }"

:findpython
set "PY="
py -3 -c "import sys, http.server; sys.exit(0 if sys.version_info >= (3, 7) else 1)" >nul 2>&1
if not errorlevel 1 set "PY=py -3"
if defined PY goto :python
python -c "import sys, http.server; sys.exit(0 if sys.version_info >= (3, 7) else 1)" >nul 2>&1
if not errorlevel 1 set "PY=python"
if defined PY goto :python
goto :powershell

:python
echo   Starting the server with Python. Your browser opens by itself in a moment.
if not defined PS echo   Open %URL% in your browser.
echo   Keep this window open while you play. Close it (or press Ctrl+C) to stop.
echo.
rem serve exactly the game folder (Python 3.7+), never whatever folder cmd happens to be in
%PY% -m http.server %PORT% --bind 127.0.0.1 --directory "%CD%\."
echo.
echo   The server stopped.
popd
pause
exit /b 0

:powershell
if not defined PS goto :nothing
if not exist "%~dp0serve.ps1" goto :nothing
echo   Python isn't installed, so the built-in PowerShell server is used instead.
echo   Your browser opens by itself in a moment.
echo.
"%PS%" -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1" -Port %PORT%
echo.
echo   The server stopped.
popd
pause
exit /b 0

:nofolder
echo   Can't open the game folder. Copy the DUB BOOTH folder to your computer, then double-click start.bat inside it.
echo.
pause
exit /b 1

:notunzipped
echo   The game files aren't next to start.bat.
echo   Unzip the whole DUB BOOTH folder first, then double-click start.bat inside it.
echo.
popd
pause
exit /b 1

:nothing
echo   Sorry - this needs Python 3.7 or newer, or Windows PowerShell, and neither was found.
echo   Install Python 3 from python.org, then double-click start.bat again.
echo   (The cartoon reels and your own video files still work: just open index.html.)
echo.
popd
pause
exit /b 1
