@echo off
cd /d "%~dp0"
set PYW=
pyw -3 -c "import tkinter" >nul 2>nul && set "PYW=pyw -3"
if not defined PYW pythonw -c "import tkinter" >nul 2>nul && set "PYW=pythonw"
if not defined PYW (
  chcp 65001 >nul
  echo Claudecito necesita Python 3 para funcionar.
  echo Te abro la pagina para descargarlo. Al instalarlo, marca "Add python.exe to PATH" y luego vuelve a abrir este archivo.
  start "" https://www.python.org/downloads/
  pause
  exit /b 1
)
start "" %PYW% claudecito.pyw --uninstall
