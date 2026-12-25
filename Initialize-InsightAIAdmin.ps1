$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot 'backend')
try {
    if (!(Test-Path 'dist/auth/bootstrap.js')) {
        npm.cmd run build
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
    $login = Read-Host 'Admin username (3-40 letters, digits, dots, hyphens or underscores)'
    $displayName = Read-Host 'Display name'
    $secret = Read-Host 'Password (at least 12 characters)' -AsSecureString
    $confirmation = Read-Host 'Confirm password' -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
    $confirmPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($confirmation)
    try {
        $chosen = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
        if ($chosen -cne [Runtime.InteropServices.Marshal]::PtrToStringBSTR($confirmPtr)) { throw 'Passwords do not match.' }
        $setupJson = @{username=$login;name=$displayName;password=$chosen} | ConvertTo-Json -Compress
        $startInfo = New-Object Diagnostics.ProcessStartInfo
        $startInfo.FileName = (Get-Command node.exe).Source
        $startInfo.Arguments = 'dist/auth/bootstrap.js'
        $startInfo.WorkingDirectory = (Get-Location).Path
        $startInfo.UseShellExecute = $false
        $startInfo.RedirectStandardInput = $true
        $process = [Diagnostics.Process]::Start($startInfo)
        $bytes = [Text.Encoding]::UTF8.GetBytes($setupJson)
        $process.StandardInput.BaseStream.Write($bytes,0,$bytes.Length)
        $process.StandardInput.Close()
        $process.WaitForExit()
        [Array]::Clear($bytes,0,$bytes.Length)
        if ($process.ExitCode -ne 0) { exit $process.ExitCode }
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($confirmPtr)
        Remove-Variable chosen,setupJson -ErrorAction SilentlyContinue
    }
} finally {
    Pop-Location
}
