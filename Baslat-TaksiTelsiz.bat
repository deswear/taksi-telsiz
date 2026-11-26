@echo off
cd /d "%~dp0"
echo TaksiTelsiz MVP baslatiliyor: http://127.0.0.1:3456
start "" "http://127.0.0.1:3456/"
node src\server.js
