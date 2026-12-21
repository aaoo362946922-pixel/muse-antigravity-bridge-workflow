# Start the Muse <-> Antigravity bridge HTTP service (loopback only).
# Usage: .\start-bridge.ps1 -ProjectDir "C:\path\to\your\project"
param([Parameter(Mandatory = $true)][string]$ProjectDir)
$ErrorActionPreference = "Stop"
$bridgeDir = Join-Path $HOME ".muse-antigravity-bridge"
New-Item -ItemType Directory -Force $bridgeDir | Out-Null
$tokenFile = Join-Path $bridgeDir "token.txt"
if (-not (Test-Path $tokenFile)) {
  $bytes = New-Object byte[] 32
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $token = -join ($bytes | ForEach-Object { $_.ToString("x2") })
  Set-Content -Path $tokenFile -Value $token -NoNewline
  Write-Host "Generated bridge token at $tokenFile (do not paste it into chat; you will enter it in Muse's secure connector form)."
}
$env:BRIDGE_TOKEN = (Get-Content $tokenFile -Raw).Trim()
$env:AGY_PROJECT_DIR = $ProjectDir
$env:BRIDGE_DIR = $bridgeDir
Write-Host "Starting bridge. Keep this window open. Ctrl+C stops it."
node (Join-Path $PSScriptRoot "bridge.mjs")
