# Usage: powershell -File scripts/package-media-harvest.ps1
# Requires Node.js >= 22 and network access for the initial Yarn install.
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$extensionRoot = Join-Path $projectRoot 'TwitterMediaHarvest'
$outputRoot = Join-Path $projectRoot 'vue_frontend/public/extensions'
Push-Location $extensionRoot
try {
    node .yarn/releases/yarn-4.9.1.cjs install --immutable
    if ($LASTEXITCODE -ne 0) { throw 'Yarn install failed' }
    # Development build does not require upstream production service credentials.
    node .yarn/releases/yarn-4.9.1.cjs build:chrome:all:dev --env standalone=true
    if ($LASTEXITCODE -ne 0) { throw 'Extension build failed' }
    $bundles = Get-ChildItem -LiteralPath (Join-Path $extensionRoot 'build/chrome') -Filter '*.js' -File
    foreach ($bundle in $bundles) {
        if (Select-String -LiteralPath $bundle.FullName -Pattern 'Sentry Logger','Transport disabled','node_modules[/\\]@sentry[/\\]','[/\\]monitors[/\\]sentry\.ts' -Quiet) {
            throw "Standalone bundle still contains Sentry telemetry: $($bundle.Name)"
        }
    }
    $manifestPath = Join-Path $extensionRoot 'build/chrome/manifest.json'
    $manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding utf8 | ConvertFrom-Json
    New-Item -ItemType Directory -Force -Path $outputRoot | Out-Null
    Compress-Archive -Path (Join-Path $extensionRoot 'build/chrome/*') -DestinationPath (Join-Path $outputRoot 'nassav-media-harvest-chrome.zip') -Force
    @{ version = $manifest.version; builtAt = [DateTime]::UtcNow.ToString('o') } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $outputRoot 'release.json') -Encoding utf8
} finally {
    Pop-Location
}
