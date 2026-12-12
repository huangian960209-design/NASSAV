# Usage: ./scripts/setup-hymt3.ps1
# Downloads the official model and creates a local alias with its correct chat template.
$ErrorActionPreference = 'Stop'
& ollama pull 'hf.co/tencent/Hy-MT3-1.8B-GGUF:Q4_K_M'
if ($LASTEXITCODE -ne 0) { throw 'Cannot download official Hy-MT3 model' }
$template = '<｜hy_begin▁of▁sentence｜>{{ range .Messages }}{{ if eq .Role "system" }}{{ .Content }}<｜hy_place▁holder▁no▁3｜>{{ else if eq .Role "user" }}<｜hy_User｜>{{ .Content }}{{ else if eq .Role "assistant" }}<｜hy_Assistant｜>{{ .Content }}<｜hy_place▁holder▁no▁2｜>{{ end }}{{ end }}<｜hy_Assistant｜>'
$payload = @{
    model = 'nassav-hymt3:1.8b-q4'
    from = 'hf.co/tencent/Hy-MT3-1.8B-GGUF:Q4_K_M'
    template = $template
    parameters = @{ stop = @('<｜hy_place▁holder▁no▁2｜>', '<｜hy_place▁holder▁no▁8｜>') }
    stream = $false
} | ConvertTo-Json -Depth 5
$result = Invoke-RestMethod 'http://127.0.0.1:11434/api/create' -Method Post -Body ([Text.Encoding]::UTF8.GetBytes($payload)) -ContentType 'application/json' -TimeoutSec 180
if ($result.status -ne 'success') { throw 'Cannot create subtitle translation alias' }
Write-Output 'Ready: nassav-hymt3:1.8b-q4'
