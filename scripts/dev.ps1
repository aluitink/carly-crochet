#Requires -Version 5.1
<#
.SYNOPSIS
  Starts the full local dev stack: Azurite, Azure Functions, Vite, and SWA emulator.
.DESCRIPTION
  Builds the API, then launches all four services. Press Ctrl+C to stop everything.
  Requires Node 22 (nvm use 22) for the SWA emulator to work.
#>
param(
  [int]$Port = 4280,
  [int]$VitePort = 5173,
  [int]$FuncPort = 7071
)

$ErrorActionPreference = "Continue"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

# --- Preflight checks ---------------------------------------------------------
$nodeMajor = [int](& node -p "process.versions.node.split('.')[0]")
if ($nodeMajor -ne 22) {
  Write-Warning "Node $nodeMajor detected. The SWA emulator requires Node 22."
  Write-Warning "Run: nvm use 22"
  $confirm = Read-Host "Continue anyway? (y/N)"
  if ($confirm -ne "y") { exit 1 }
}

foreach ($cmd in @("func", "swa")) {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
    Write-Error "$cmd not found. Install with: npm i -g azure-functions-core-tools@4 @azure/static-web-apps-cli"
  }
}

# --- Build --------------------------------------------------------------------
Write-Host "`n[1/5] Building API..." -ForegroundColor Cyan
& npm run build 2>&1 | ForEach-Object { Write-Host "  $_" }
if ($LASTEXITCODE -ne 0) { Write-Error "Build failed."; exit 1 }

Write-Host "[2/5] Installing API runtime deps..." -ForegroundColor Cyan
& npm install --prefix api-dist --omit=dev 2>&1 | ForEach-Object { Write-Host "  $_" }
if ($LASTEXITCODE -ne 0) { Write-Error "API dependency install failed."; exit 1 }

Copy-Item api\local.settings.example.json api-dist\local.settings.json -Force

# --- Process management -------------------------------------------------------
$children = @()
$stopped = $false

function Stop-All {
  $script:stopped = $true
  Write-Host "`nShutting down..." -ForegroundColor Yellow
  foreach ($p in $script:children) {
    if ($p -and -not $p.HasExited) {
      try {
        # Kill the entire process tree
        $proc = Get-Process -Id $p.Id -ErrorAction SilentlyContinue
        if ($proc) {
          $proc | ForEach-Object {
            Get-CimInstance Win32_Process -Filter "ParentProcessId = $($_.Id)" -ErrorAction SilentlyContinue |
              ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
            Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue
          }
        }
      } catch {}
    }
  }
  Start-Sleep -Seconds 1
  foreach ($p in $script:children) {
    if ($p -and -not $p.HasExited) {
      try { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } catch {}
    }
  }
}

trap { Stop-All; exit 1 }

# --- Start services -----------------------------------------------------------
Write-Host "[3/5] Starting Azurite (blob storage)..." -ForegroundColor Cyan
# Use the local azurite binary directly via node to avoid npx resolution issues
$azuriteBin = Join-Path $Root "node_modules\.bin\azurite.cmd"
if (-not (Test-Path $azuriteBin)) {
  # Fall back to global npx
  $azurite = Start-Process -FilePath "npx" -ArgumentList "azurite --silent --disableTelemetry --location .azurite" `
    -WorkingDirectory $Root -PassThru -WindowStyle Hidden
} else {
  $azurite = Start-Process -FilePath "cmd" -ArgumentList "/c `"$azuriteBin`" --silent --disableTelemetry --location .azurite" `
    -WorkingDirectory $Root -PassThru -WindowStyle Hidden
}
$children += $azurite

# Verify Azurite is up
$azuriteUp = $false
for ($i = 0; $i -lt 20; $i++) {
  try {
    $tcp = New-Object System.Net.Sockets.TcpClient
    $tcp.Connect("127.0.0.1", 10000)
    $tcp.Close()
    $azuriteUp = $true; break
  } catch {
    if ($azurite.HasExited) { break }
    Start-Sleep -Seconds 1
  }
}
if (-not $azuriteUp) {
  if ($azurite.HasExited) { Write-Error "Azurite process exited (code $($azurite.ExitCode))." }
  else { Write-Error "Azurite did not respond on :10000." }
  Stop-All; exit 1
}
Write-Host "      Azurite ready on :10000" -ForegroundColor Green

Write-Host "[4/5] Starting Azure Functions..." -ForegroundColor Cyan
# Use cmd /c to ensure the func.cmd shim is resolved correctly
$func = Start-Process -FilePath "cmd" -ArgumentList "/c func start" `
  -WorkingDirectory (Join-Path $Root "api-dist") -PassThru -WindowStyle Hidden
$children += $func

# Wait for Functions to be ready
$funcUp = $false
for ($i = 0; $i -lt 30; $i++) {
  try {
    $tcp = New-Object System.Net.Sockets.TcpClient
    $tcp.Connect("127.0.0.1", $FuncPort)
    $tcp.Close()
    $funcUp = $true; break
  } catch {
    Start-Sleep -Seconds 1
  }
}
if (-not $funcUp) { Write-Error "Azure Functions did not start."; Stop-All; exit 1 }
Write-Host "      Functions ready on :$FuncPort" -ForegroundColor Green

Write-Host "[5/5] Starting Vite + SWA emulator..." -ForegroundColor Cyan
$vite = Start-Process -FilePath "cmd" -ArgumentList "/c npm run dev -- --port $VitePort --strictPort" `
  -WorkingDirectory $Root -PassThru -WindowStyle Hidden
$children += $vite

# Wait for Vite
$viteUp = $false
for ($i = 0; $i -lt 15; $i++) {
  try {
    $tcp = New-Object System.Net.Sockets.TcpClient
    $tcp.Connect("127.0.0.1", $VitePort)
    $tcp.Close()
    $viteUp = $true; break
  } catch { Start-Sleep -Seconds 1 }
}
if (-not $viteUp) { Write-Error "Vite did not start."; Stop-All; exit 1 }
Write-Host "      Vite ready on :$VitePort" -ForegroundColor Green

# SWA emulator in foreground (so its logs are visible)
Write-Host ""
Write-Host "============================================" -ForegroundColor Green
Write-Host "  Local dev stack is running!" -ForegroundColor Green
Write-Host "  Storefront:  http://localhost:$Port" -ForegroundColor Green
Write-Host "  Admin:       http://localhost:$Port/admin" -ForegroundColor Green
Write-Host "  API:         http://localhost:$FuncPort/api" -ForegroundColor Green
Write-Host ""
Write-Host "  Press Ctrl+C to stop everything." -ForegroundColor Yellow
Write-Host "============================================" -ForegroundColor Green
Write-Host ""

$swa = Start-Process -FilePath "cmd" `
  -ArgumentList "/c swa start http://127.0.0.1:$VitePort --api-location http://127.0.0.1:$FuncPort --swa-config-location public" `
  -WorkingDirectory $Root -PassThru
$children += $swa

# Wait for SWA
$swaUp = $false
for ($i = 0; $i -lt 15; $i++) {
  try {
    $tcp = New-Object System.Net.Sockets.TcpClient
    $tcp.Connect("127.0.0.1", $Port)
    $tcp.Close()
    $swaUp = $true; break
  } catch { Start-Sleep -Seconds 1 }
}
if (-not $swaUp) { Write-Error "SWA emulator did not start."; Stop-All; exit 1 }
Write-Host "SWA emulator ready on :$Port" -ForegroundColor Green

# Keep script alive until a child exits or Ctrl+C
while (-not $stopped) {
  foreach ($p in $children) {
    if ($p -and $p.HasExited) {
      Write-Warning "A service exited unexpectedly (PID $($p.Id)). Shutting down."
      Stop-All
      exit 1
    }
  }
  Start-Sleep -Seconds 2
}
