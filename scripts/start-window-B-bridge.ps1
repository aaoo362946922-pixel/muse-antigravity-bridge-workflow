# Window B: start the bridge in a fresh PowerShell window. Keep it open.
# Change -ProjectDir when switching projects, and open the same project in Antigravity.
cd C:\tools\muse-antigravity-bridge
powershell -ExecutionPolicy Bypass -File .\start-bridge.ps1 -ProjectDir "D:\path\to\your-project"
