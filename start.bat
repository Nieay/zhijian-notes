@echo off
setlocal
cd /d "%~dp0"

set "PY="
python -c "import sys" >nul 2>nul
if not errorlevel 1 set "PY=python"
if not defined PY (
  py -3 -c "import sys" >nul 2>nul
  if not errorlevel 1 set "PY=py -3"
)

if not defined PY (
  echo.
  echo  [ERROR] Python 3.8+ was not found on this computer.
  echo.
  echo  Please install Python from:
  echo    https://www.python.org/downloads/
  echo  During installation, check "Add Python to PATH".
  echo.
  pause
  exit /b 1
)

echo Starting Zhijian Notes...
echo.
%PY% server.py --open
if errorlevel 1 pause
