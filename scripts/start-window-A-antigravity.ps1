# Window A: start Antigravity with CDP debug port and verify it.
# After the OK line and Browser version, leave this window alone.
# Do not rerun start-antigravity.ps1 while Antigravity is running.
# Do not press Ctrl+C here. Do not start the bridge in this window.
Stop-Process -Name Antigravity -Force -ErrorAction SilentlyContinue
try { Get-NetTCPConnection -LocalPort 17321 -State Listen -ErrorAction Stop | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force } } catch {}
Start-Sleep 2
cd C:\tools\muse-antigravity-bridge
powershell -ExecutionPolicy Bypass -File .\start-antigravity.ps1
$p = Get-Content $HOME\.muse-antigravity-bridge\port
"CDP port=$p"
Invoke-RestMethod "http://127.0.0.1:$p/json/version" | Select-Object Browser
