$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

$title = "Financial Reporting Workbench"
$host.UI.RawUI.WindowTitle = $title
$esc = [char]27
Write-Host "$esc]0;$title$([char]7)" -NoNewline

$rootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$appDir = Join-Path $rootDir "web-app"

function Set-WorkbenchTitle {
    param([string]$Text)
    $host.UI.RawUI.WindowTitle = $Text
    $escLocal = [char]27
    Write-Host "$escLocal]0;$Text$([char]7)" -NoNewline
}

function Find-FreePort {
    param(
        [int]$Start = 3001,
        [int]$End = 3010
    )

    for ($port = $Start; $port -le $End; $port++) {
        $occupied = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue
        if (-not $occupied) {
            return $port
        }
    }
    return $null
}

if (-not (Test-Path $appDir)) {
    Write-Host "[ERROR] web-app folder not found: $appDir"
    exit 1
}

if (-not (Test-Path (Join-Path $appDir "package.json"))) {
    Write-Host "[ERROR] package.json not found: $(Join-Path $appDir "package.json")"
    exit 1
}

$npmCommand = Get-Command npm.cmd -ErrorAction SilentlyContinue
$npm = if ($npmCommand) { $npmCommand.Source } else { $null }
if (-not $npm) {
    Write-Host "[ERROR] npm.cmd not found. Please install Node.js first."
    exit 1
}

$port = Find-FreePort
if (-not $port) {
    Write-Host "[ERROR] No free preview port found in 3001-3010."
    exit 1
}

$webUrl = "http://localhost:$port"

Push-Location $appDir
try {
    if (-not (Test-Path (Join-Path $appDir "node_modules"))) {
        Write-Host "[INFO] First run: npm install"
        & $npm install
        if ($LASTEXITCODE -ne 0) {
            throw "npm install failed."
        }
    }

    if ($port -ne 3001) {
        Write-Host "[WARN] Port 3001 is already occupied, so preview will use port $port."
    }

    Write-Host "[INFO] Starting dev server on port $port ..."
    Write-Host "[INFO] Keep this window open; refresh browser to preview updates."
    Write-Host "[INFO] Opening browser: $webUrl"
    Start-Process $webUrl | Out-Null

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $npm
    $psi.Arguments = "run dev -- --port $port"
    $psi.WorkingDirectory = $appDir
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
    $psi.StandardErrorEncoding = [System.Text.Encoding]::UTF8

    $proc = New-Object System.Diagnostics.Process
    $proc.StartInfo = $psi
    $proc.Start() | Out-Null

    while (-not $proc.HasExited) {
        while (-not $proc.StandardOutput.EndOfStream) {
            $line = $proc.StandardOutput.ReadLine()
            if ($null -ne $line) {
                Write-Host $line
                Set-WorkbenchTitle $title
            }
        }
        while (-not $proc.StandardError.EndOfStream) {
            $line = $proc.StandardError.ReadLine()
            if ($null -ne $line) {
                Write-Host $line
                Set-WorkbenchTitle $title
            }
        }
        Start-Sleep -Milliseconds 80
    }

    while (-not $proc.StandardOutput.EndOfStream) {
        $line = $proc.StandardOutput.ReadLine()
        if ($null -ne $line) {
            Write-Host $line
        }
    }
    while (-not $proc.StandardError.EndOfStream) {
        $line = $proc.StandardError.ReadLine()
        if ($null -ne $line) {
            Write-Host $line
        }
    }

    Set-WorkbenchTitle $title

    if ($proc.ExitCode -ne 0) {
        Write-Host "[ERROR] npm run dev failed."
        exit $proc.ExitCode
    }
}
finally {
    Pop-Location
}
