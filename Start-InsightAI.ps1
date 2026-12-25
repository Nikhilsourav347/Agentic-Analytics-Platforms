param([switch]$SkipOllamaStart)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Push-Location -LiteralPath $PSScriptRoot
try {
    if (!(Test-Path -LiteralPath 'backend/.env')) {
        Copy-Item -LiteralPath 'backend/.env.example' -Destination 'backend/.env'
    }
    if (!(Test-Path -LiteralPath 'node_modules/concurrently') -or !(Test-Path -LiteralPath 'backend/node_modules/dotenv') -or !(Test-Path -LiteralPath 'frontend/node_modules/vite')) {
        throw 'Install the project dependencies once with npm.cmd run install:all.'
    }

    $settings = node.exe -e "const cfg={...require('./backend/node_modules/dotenv').parse(require('node:fs').readFileSync('backend/.env')),...process.env}; const db=new URL(cfg.MONGODB_URI||'mongodb://127.0.0.1:27017/insightai'); console.log(JSON.stringify({port:cfg.PORT||5000,provider:cfg.LLM_PROVIDER||'ollama',url:cfg.OLLAMA_BASE_URL||'http://127.0.0.1:11434',host:db.hostname,dbPort:db.port||27017,models:[cfg.ORCHESTRATOR_MODEL||'insightai-orchestrator:1.5b',cfg.QUERY_MODEL||'insightai-query:1.5b',cfg.INSIGHTS_MODEL||'insightai-insights:1.5b']}))" | ConvertFrom-Json
    $env:INSIGHTAI_API_PORT = [string]$settings.port

    $tcp = New-Object System.Net.Sockets.TcpClient
    try {
        $probe = $tcp.ConnectAsync($settings.host, [int]$settings.dbPort)
        if (!$probe.Wait(2000) -or !$tcp.Connected) { throw 'MongoDB unreachable' }
        Write-Host "MongoDB port is reachable ($($settings.host):$($settings.dbPort))."
    } catch {
        Write-Warning 'Start the local MongoDB service or mongod. The dashboard can open while database analytics is unavailable.'
    } finally {
        $tcp.Dispose()
    }

    if ($settings.provider -eq 'ollama') {
        $ollamaUri = [Uri]$settings.url
        if ($ollamaUri.Scheme -ne 'http' -or $ollamaUri.Host -notin @('localhost', '127.0.0.1', '[::1]')) {
            throw 'Use a loopback HTTP OLLAMA_BASE_URL for native startup.'
        }
        $tagsUri = $ollamaUri.GetLeftPart([UriPartial]::Authority) + '/api/tags'
        $tags = $null
        try { $tags = Invoke-RestMethod -Uri $tagsUri -TimeoutSec 2 -MaximumRedirection 0 } catch {}
        if (!$tags -and !$SkipOllamaStart) {
            $ollamaBinary = (Get-Command ollama.exe -ErrorAction SilentlyContinue).Source
            if (!$ollamaBinary) {
                $ollamaBinary = @("$env:LOCALAPPDATA\Programs\Ollama\ollama.exe", "$env:LOCALAPPDATA\Ollama\ollama.exe") |
                    Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
            }
            if ($ollamaBinary) {
                $env:OLLAMA_NO_CLOUD = '1'
                $env:OLLAMA_MAX_LOADED_MODELS = '1'
                $env:OLLAMA_NUM_PARALLEL = '1'
                $env:OLLAMA_HOST = $ollamaUri.Authority
                Start-Process -FilePath $ollamaBinary -ArgumentList 'serve' -WindowStyle Hidden
                for ($i = 0; !$tags -and $i -lt 8; $i++) {
                    Start-Sleep -Seconds 1
                    try { $tags = Invoke-RestMethod -Uri $tagsUri -TimeoutSec 2 -MaximumRedirection 0 } catch {}
                }
            }
        }
        if (!$tags) { Write-Warning 'Ollama is unavailable. Start Ollama to use the custom models.' }
        else {
            foreach ($model in $settings.models) {
                if ($tags.models.name -contains $model) { Write-Host "Ollama model ready $model" }
                else { Write-Warning "Ollama does not list $model. Check the tag with ollama list." }
            }
        }
    }
    Write-Host 'Open http://127.0.0.1:3000 once Vite is ready.'
    npm.cmd run dev
} finally {
    Pop-Location
}
