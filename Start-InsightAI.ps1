param([switch]$SkipOllamaStart)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Test-MongoPort([string]$MongoHost, [int]$MongoPort, [int]$TimeoutMs = 2000) {
    $tcp = New-Object System.Net.Sockets.TcpClient
    try {
        $probe = $tcp.ConnectAsync($MongoHost, $MongoPort)
        return $probe.Wait($TimeoutMs) -and $tcp.Connected
    } catch {
        return $false
    } finally {
        $tcp.Dispose()
    }
}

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

    $mongoPort = [int]$settings.dbPort
    $mongoReady = Test-MongoPort $settings.host $mongoPort
    if (!$mongoReady -and $settings.host -in @('127.0.0.1', 'localhost') -and $mongoPort -eq 27017) {
        $runtime = Join-Path $PSScriptRoot '.local-test-runtime'
        $data = Join-Path $runtime 'data'
        if (Test-Path -LiteralPath (Join-Path $data 'WiredTiger') -PathType Leaf) {
            $mongod = Get-ChildItem -LiteralPath $runtime -Directory -Filter 'mongodb-win32-*' |
                Sort-Object Name -Descending | ForEach-Object { Join-Path $_.FullName 'bin/mongod.exe' } |
                Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
            if ($mongod) {
                $log = Join-Path $runtime 'mongo.log'
                $mongoArgs = @('--dbpath', ('"' + $data + '"'), '--port', '27017', '--bind_ip', '127.0.0.1',
                    '--logpath', ('"' + $log + '"'), '--logappend', '--wiredTigerCacheSizeGB', '0.25',
                    '--setParameter', 'diagnosticDataCollectionEnabled=false')
                $process = Start-Process -FilePath $mongod -ArgumentList $mongoArgs -WindowStyle Hidden -PassThru
                for ($attempt = 0; $attempt -lt 20 -and !$mongoReady -and !$process.HasExited; $attempt++) {
                    Start-Sleep -Milliseconds 350
                    $mongoReady = Test-MongoPort $settings.host $mongoPort 350
                }
            }
        }
    }
    if ($mongoReady) {
        Write-Host "MongoDB port is reachable ($($settings.host):$($settings.dbPort))."
    } else {
        Write-Warning 'Start the local MongoDB service or mongod. The dashboard can open while database analytics is unavailable.'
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
