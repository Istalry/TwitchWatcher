# Starts TwitchWatcher.exe, checks that it answers and reports the expected version, then shuts it down.
#
#   pwsh scripts/smoke-test.ps1 -Exe server/dist/TwitchWatcher.exe -ExpectedVersion 2.2.0
#
# Used by .github/workflows/release.yml for both the bare exe and the installed copy.
param(
    [Parameter(Mandatory = $true)][string]$Exe,
    [Parameter(Mandatory = $true)][string]$ExpectedVersion,
    [int]$TimeoutSeconds = 30
)
$ErrorActionPreference = 'Stop'

$exePath = (Resolve-Path $Exe).Path
$logDir = Join-Path ([System.IO.Path]::GetTempPath()) "twitchwatcher-smoke-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
New-Item -ItemType Directory -Path $logDir | Out-Null
$stdout = Join-Path $logDir 'stdout.log'
$stderr = Join-Path $logDir 'stderr.log'

$env:NO_BROWSER = '1'
$env:NO_UPDATE_CHECK = '1'
Write-Host "Starting $exePath"
$proc = Start-Process -FilePath $exePath -WorkingDirectory (Split-Path $exePath) -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr

function Fail([string]$message) {
    Get-Content $stdout, $stderr -ErrorAction SilentlyContinue
    Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
    Write-Error $message
    exit 1
}

$status = $null
for ($i = 0; $i -lt $TimeoutSeconds; $i++) {
    Start-Sleep -Seconds 1
    if ($proc.HasExited) { Fail "The exe exited early with code $($proc.ExitCode)" }
    try {
        $status = Invoke-RestMethod -Uri http://localhost:3000/api/setup/status -TimeoutSec 2
        break
    } catch {}
}
if (-not $status) { Fail "The exe did not answer on :3000 within $TimeoutSeconds s" }

$info = Invoke-RestMethod -Uri http://localhost:3000/api/system/info -TimeoutSec 5
Write-Host "Running version $($info.version), data dir $($info.dataDir), setup complete: $($status.isSetupComplete)"
if ($info.version -ne $ExpectedVersion) { Fail "Exe reports version $($info.version), expected $ExpectedVersion" }

Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/shutdown -TimeoutSec 5 | Out-Null
if (-not $proc.WaitForExit(10000)) { Fail 'The exe did not exit after /api/shutdown' }
Get-Content $stdout
Write-Host 'Smoke test passed.'
