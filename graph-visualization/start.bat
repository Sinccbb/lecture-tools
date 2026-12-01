@echo off
title Graph Visualizer Server
cd /d "%~dp0"

echo Menjalankan Graph Visualizer Backend di http://localhost:8000 ...
start "" cmd /c "timeout /t 1 /nobreak >nul & start http://localhost:8000"
python server.py
pause
