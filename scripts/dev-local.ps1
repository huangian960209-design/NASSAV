<#
.SYNOPSIS
  Start or stop the Nyxia local (non-Docker) development stack on Windows.

.DESCRIPTION
  Opens one PowerShell window per service: Redis, Byparr, Ollama (when needed),
  Django API, the default / scrape / download Celery workers, optional Celery
  Beat, and the Vite dev server. Requires Python deps (uv), Redis for Windows,
  Node.js with corepack, a local Byparr checkout, and django_backend/.env.
  See docs/local-dev-windows.md.

.EXAMPLE
  .\scripts\dev-local.ps1            # start everything
  .\scripts\dev-local.ps1 -Beat      # also start Celery Beat
  .\scripts\dev-local.ps1 -NoByparr  # skip the Cloudflare browser service
  .\scripts\dev-local.ps1 -NoOllama  # skip starting Ollama (translation unavailable)
  .\scripts\dev-local.ps1 -Stop      # stop everything started by this script
  .\scripts\dev-local.ps1 -UseWindowsTerminal  # one Windows Terminal window, tab per service
  .\scripts\start-nyxia.bat          # same as -UseWindowsTerminal (double-click friendly)
#>
param(
    [switch]$Stop,
    [switch]$Beat,
    [switch]$NoByparr,
    [switch]$NoOllama,
    [switch]$UseWindowsTerminal
)

$ErrorActionPreference = 'Stop'

trap {
    Write-Host ''
    Write-Host "Nyxia startup failed: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}

$Root = Split-Path -Parent $PSScriptRoot
$Backend = Join-Path $Root 'django_backend'
$Frontend = Join-Path $Root 'vue_frontend'
$Python = Join-Path $Backend '.venv\Scripts\python.exe'
# redis-server is an MSYS2 build; keep its data under an ASCII-only path.
$StateDir = Join-Path $env:LOCALAPPDATA 'nassav-dev'
$RedisDir = Join-Path $StateDir 'redis'
$PidFile = Join-Path $StateDir 'pids.json'
$ByparrDir = Join-Path $StateDir 'byparr'
$ByparrPort = 8192
$OllamaPort = 11434
$OllamaExe = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'
$CaBundle = Join-Path $StateDir 'cacert.pem'
$script:OllamaStartedByScript = $false

function Get-OllamaExecutable {
    if (Test-Path -LiteralPath $OllamaExe) { return $OllamaExe }
    $cmd = Get-Command ollama -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    return $null
}

function Stop-ProcessesByDevSignature {
    param(
        [string]$BackendPath,
        [string]$FrontendPath,
        [string]$ByparrPath,
        [bool]$StopOllama = $false
    )
    $backendLit = [regex]::Escape($BackendPath)
    $frontendLit = [regex]::Escape($FrontendPath)
    $byparrLit = if ($ByparrPath) { [regex]::Escape($ByparrPath) } else { $null }

    Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | ForEach-Object {
        $cmd = $_.CommandLine
        if (-not $cmd) { return }
        $match = ($cmd -match 'redis-server' -and $cmd -match '\s6379')
        if (-not $match -and $cmd -match $backendLit) {
            $match = $cmd -match 'uvicorn|celery'
        }
        if (-not $match -and $cmd -match $frontendLit) {
            $match = $cmd -match 'pnpm|vite'
        }
        if (-not $match -and $byparrLit -and $cmd -match $byparrLit) {
            $match = $cmd -match 'main\.py'
        }
        if ($StopOllama -and -not $match -and $cmd -match '(?i)ollama(\.exe)?' -and $cmd -match '\sserve\b') {
            $match = $true
        }
        if ($match) {
            & taskkill.exe /T /F /PID $_.ProcessId | Out-Null
            Write-Host "Stopped process tree (pid $($_.ProcessId))"
        }
    }
}

function Stop-Stack {
    if (-not (Test-Path $PidFile)) {
        Write-Host 'No running stack recorded.'
        return
    }
    $raw = Get-Content $PidFile -Raw | ConvertFrom-Json
    if ($raw.PSObject.Properties['launcher']) {
        $stopOllama = $false
        if ($raw.PSObject.Properties['ollamaStarted']) {
            $stopOllama = [bool]$raw.ollamaStarted
        }
        Stop-ProcessesByDevSignature -BackendPath $raw.backend -FrontendPath $raw.frontend `
            -ByparrPath $(if ($raw.byparr) { $raw.byparr } else { $null }) -StopOllama $stopOllama
        Remove-Item $PidFile -Force
        return
    }
    foreach ($entry in @($raw)) {
        if ($entry.pid -and (Get-Process -Id $entry.pid -ErrorAction SilentlyContinue)) {
            & taskkill.exe /T /F /PID $entry.pid | Out-Null
            Write-Host "Stopped $($entry.name) (pid $($entry.pid))"
        }
    }
    Remove-Item $PidFile -Force
}

function Test-PortListening([int]$Port) {
    [bool](Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue)
}

function Wait-Port([int]$Port, [int]$TimeoutSeconds, [string]$Name) {
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        if (Test-PortListening $Port) { return }
        Start-Sleep -Milliseconds 500
    }
    throw "$Name did not start listening on port $Port within $TimeoutSeconds s; check its window."
}

$script:WtSessionStarted = $false
$PsExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'

function Start-ServiceWindow([string]$Name, [string]$Directory, [string]$Command) {
    $script = @"
`$Host.UI.RawUI.WindowTitle = 'Nyxia $Name'
Set-Location -LiteralPath '$Directory'
$Command
"@
    $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($script))
    $psArgs = @(
        '-NoExit', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', $encoded
    )

    if ($UseWindowsTerminal) {
        if (-not (Get-Command wt -ErrorAction SilentlyContinue)) {
            throw 'Windows Terminal (wt.exe) is not on PATH. Install it from the Store or use dev-local.ps1 without -UseWindowsTerminal.'
        }
        # wt --title takes one token; spaces break parsing (e.g. "Nyxia redis" -> run redis.exe).
        $tabTitle = "Nyxia-$Name"
        if (-not $script:WtSessionStarted) {
            $wtArgs = @('nt', '--title', $tabTitle, '--', $PsExe) + $psArgs
            $script:WtSessionStarted = $true
        } else {
            $wtArgs = @('-w', '0', 'nt', '--title', $tabTitle, '--', $PsExe) + $psArgs
        }
        Start-Process -FilePath wt.exe -ArgumentList $wtArgs | Out-Null
        return [pscustomobject]@{ name = $Name; pid = $null }
    }

    $process = Start-Process powershell.exe -PassThru -ArgumentList $psArgs
    [pscustomobject]@{ name = $Name; pid = $process.Id }
}

if ($Stop) {
    Stop-Stack
    return
}

if (Test-Path $PidFile) {
    Write-Host 'A previous stack is recorded; stopping it first.'
    Stop-Stack
}

# Pick up PATH entries added by winget (Redis, ffmpeg) since this shell started.
$env:Path = @(
    'C:\Program Files\nodejs',
    [Environment]::GetEnvironmentVariable('Path', 'Machine'),
    [Environment]::GetEnvironmentVariable('Path', 'User')
) -join ';'
# The repo path contains characters outside the legacy console code page.
$env:PYTHONUTF8 = '1'
$env:PYTHONIOENCODING = 'utf-8'

if (-not (Test-Path (Join-Path $Backend '.env'))) {
    throw 'django_backend/.env is missing; see docs/local-dev-windows.md.'
}
foreach ($tool in 'uv', 'redis-server', 'corepack', 'ffmpeg') {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "$tool is not on PATH; see docs/local-dev-windows.md."
    }
}
if (Get-Command docker -ErrorAction SilentlyContinue) {
    # Docker Desktop may be installed without its engine currently running.
    # Native stderr becomes a terminating error under Stop in Windows PowerShell,
    # so probe Docker without allowing an unavailable engine to abort local mode.
    $previousErrorActionPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $runningNyxia = & docker ps --filter 'label=com.docker.compose.project=nyxia' `
            --filter 'status=running' -q 2>$null
        $dockerExitCode = $LASTEXITCODE
        $runningLegacy = if ($dockerExitCode -eq 0) {
            & docker ps --filter 'label=com.docker.compose.project=nassav' `
                --filter 'status=running' -q 2>$null
        } else { @() }
        $running = @($runningNyxia) + @($runningLegacy) | Where-Object { $_ }
    } finally {
        $ErrorActionPreference = $previousErrorActionPreference
    }
    if ($dockerExitCode -eq 0 -and $running) {
        throw 'Compose containers for nyxia/nassav are running and share the same SQLite database. Run "docker compose stop" first.'
    }
    if ($dockerExitCode -ne 0) {
        Write-Warning 'Docker is installed but its engine is unavailable; skipping the Compose container check.'
    }
}
$ports = @(6379, 9790, 9780)
if (-not $NoByparr) {
    if (-not (Test-Path (Join-Path $ByparrDir '.venv\Scripts\python.exe'))) {
        throw "Byparr is not installed in $ByparrDir; see docs/local-dev-windows.md or pass -NoByparr."
    }
    $ports += $ByparrPort
}
foreach ($port in $ports) {
    if (Test-PortListening $port) {
        throw "Port $port is already in use."
    }
}

# curl_cffi's libcurl cannot open certifi's CA file under this repo's non-ASCII path.
New-Item -ItemType Directory -Force $StateDir | Out-Null
Copy-Item -LiteralPath (Join-Path $Backend '.venv\Lib\site-packages\certifi\cacert.pem') -Destination $CaBundle -Force
$env:CURL_CA_BUNDLE = $CaBundle

Push-Location $Backend
try {
    & uv sync --frozen --quiet
    if ($LASTEXITCODE -ne 0) { throw 'uv sync failed.' }
    & $Python manage.py migrate --noinput
    if ($LASTEXITCODE -ne 0) { throw 'migrate failed.' }
} finally {
    Pop-Location
}

New-Item -ItemType Directory -Force $RedisDir | Out-Null
$started = @()
$started += Start-ServiceWindow 'redis' $RedisDir `
    "redis-server --bind 127.0.0.1 --port 6379 --dir . --appendonly yes"
Wait-Port 6379 20 'Redis'

if (-not $NoByparr) {
    $started += Start-ServiceWindow 'byparr' $ByparrDir `
        "`$env:HOST = '127.0.0.1'; `$env:PORT = '$ByparrPort'; & '.\.venv\Scripts\python.exe' main.py"
}

if (-not $NoOllama) {
    if (Test-PortListening $OllamaPort) {
        Write-Host "Ollama is already listening on port $OllamaPort."
    } else {
        $ollamaBin = Get-OllamaExecutable
        if (-not $ollamaBin) {
            Write-Warning 'Ollama is not installed; title translation will be unavailable. Install: winget install -e Ollama.Ollama'
        } else {
            $ollamaDir = Split-Path -Parent $ollamaBin
            $started += Start-ServiceWindow 'ollama' $ollamaDir "& '$ollamaBin' serve"
            Wait-Port $OllamaPort 60 'Ollama'
            $script:OllamaStartedByScript = $true
            Push-Location $Backend
            try {
                & $Python manage.py ensure_ollama_model --check-only 2>&1 | Out-Host
                if ($LASTEXITCODE -ne 0) {
                    Write-Warning 'Translation model is missing. After startup run: cd django_backend; uv run python manage.py ensure_ollama_model'
                }
            } catch {
                Write-Warning "Could not verify the Ollama translation model: $($_.Exception.Message)"
            } finally {
                Pop-Location
            }
        }
    }
}

$started += Start-ServiceWindow 'api' $Backend `
    "& '$Python' -m uvicorn django_project.asgi:application --host 127.0.0.1 --port 9790 --reload"

# Celery's default prefork pool is unsupported on Windows.
$workerArgs = '-l INFO -c 1 --prefetch-multiplier=1 --pool=solo'
foreach ($queue in 'default', 'scrape', 'download') {
    $started += Start-ServiceWindow "worker-$queue" $Backend `
        "& '$Python' -m celery -A django_project worker -Q $queue -n $queue@%h $workerArgs"
}
if ($Beat) {
    New-Item -ItemType Directory -Force (Join-Path $Backend 'celery_beat') | Out-Null
    $started += Start-ServiceWindow 'beat' $Backend `
        "& '$Python' -m celery -A django_project beat -l INFO -s celery_beat/schedule"
}

$started += Start-ServiceWindow 'frontend' $Frontend 'corepack pnpm dev'

New-Item -ItemType Directory -Force $StateDir | Out-Null
if ($UseWindowsTerminal) {
    @{
        launcher      = 'windows-terminal'
        backend       = $Backend
        frontend      = $Frontend
        byparr        = $(if ($NoByparr) { $null } else { $ByparrDir })
        ollamaStarted = [bool]$script:OllamaStartedByScript
        services      = @($started)
    } | ConvertTo-Json -Depth 4 | Set-Content -Path $PidFile -Encoding UTF8
} else {
    ConvertTo-Json @($started) | Set-Content -Path $PidFile -Encoding UTF8
}

Wait-Port 9790 60 'Django API'
Wait-Port 9780 60 'Vite'
if (-not $NoByparr) {
    Wait-Port $ByparrPort 120 'Byparr'
}

Write-Host ''
Write-Host 'Nyxia local stack is running:'
Write-Host '  Frontend  http://127.0.0.1:9780'
Write-Host '  API       http://127.0.0.1:9790'
if (-not $NoByparr) {
    Write-Host "  Byparr    http://127.0.0.1:$ByparrPort"
}
if (-not $NoOllama -and (Test-PortListening $OllamaPort)) {
    Write-Host "  Ollama    http://127.0.0.1:$OllamaPort"
}
Write-Host 'Stop with:  .\scripts\dev-local.ps1 -Stop'
