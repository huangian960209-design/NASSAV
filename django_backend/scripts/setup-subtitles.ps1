# Usage: ./scripts/setup-subtitles.ps1 [-EnvironmentPath ABSOLUTE_DIRECTORY]
# Install the pinned optional AI runtime; models are downloaded on first generation.
param([string]$EnvironmentPath = (Join-Path $PSScriptRoot '../.subtitle-venv'))
$ErrorActionPreference = 'Stop'
$EnvironmentPath = [IO.Path]::GetFullPath($EnvironmentPath)
$revision = 'b775a3eb79968846d4b5429c4b50934b94cd7ff6'
& uv venv --python 3.12 $EnvironmentPath
if ($LASTEXITCODE -ne 0) { throw 'Cannot create subtitle Python environment' }
$interpreter = Join-Path $EnvironmentPath 'Scripts/python.exe'
& uv pip install --python $interpreter "uav-downloader @ git+https://github.com/Alos21750/UAV-Downloader.git@$revision"
if ($LASTEXITCODE -ne 0) { throw 'Cannot install pinned subtitle engine' }
& $interpreter (Join-Path $PSScriptRoot '../nassav/subtitles/runner.py') --probe
if ($LASTEXITCODE -ne 0) { throw 'Subtitle runtime probe failed' }
Write-Output "NASSAV_SUBTITLE_PYTHON=$interpreter"
