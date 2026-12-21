# Start Antigravity desktop app with a loopback-only CDP debug port.
param([string]$Exe = "")
$ErrorActionPreference = "Stop"
$bridgeDir = Join-Path $HOME ".muse-antigravity-bridge"
New-Item -ItemType Directory -Force $bridgeDir | Out-Null

if (Get-Process Antigravity -ErrorAction SilentlyContinue) {
  Write-Host "Antigravity is already running. Close it fully (check the tray), then run this again." -ForegroundColor Yellow
  exit 1
}
if (-not $Exe) {
  $candidates = @(
    "$env:LOCALAPPDATA\Programs\antigravity\Antigravity.exe",
    "$env:LOCALAPPDATA\Programs\Antigravity\Antigravity.exe",
    "$env:ProgramFiles\Antigravity\Antigravity.exe"
  )
  $Exe = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
}
if (-not $Exe -or -not (Test-Path $Exe)) {
  Write-Host "Antigravity.exe not found. Re-run with -Exe ""C:\full\path\Antigravity.exe""" -ForegroundColor Red
  exit 1
}
$port = Get-Random -Minimum 20000 -Maximum 40000
Start-Process $Exe -ArgumentList "--remote-debugging-port=$port", "--remote-debugging-address=127.0.0.1"
$ok = $false
foreach ($i in 1..30) {
  Start-Sleep -Milliseconds 500
  try {
    $v = Invoke-RestMethod -Uri "http://127.0.0.1:$port/json/version" -TimeoutSec 2
    if ($v) { $ok = $true; break }
  } catch {}
}
if (-not $ok) { Write-Host "CDP port $port did not come up." -ForegroundColor Red; exit 1 }
$conn = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
$bad = $conn | Where-Object { $_.LocalAddress -ne "127.0.0.1" }
if ($bad) {
  Write-Host "Debug port is NOT loopback-only ($($bad.LocalAddress)). Closing Antigravity for safety." -ForegroundColor Red
  Get-Process Antigravity -ErrorAction SilentlyContinue | Stop-Process -Force
  exit 1
}
Set-Content -Path (Join-Path $bridgeDir "port") -Value $port -NoNewline
Write-Host "OK Antigravity started, CDP on 127.0.0.1:$port (local-only)." -ForegroundColor Green
Write-Host "Open your project in Antigravity and open its agent chat, then run start-bridge.ps1"
