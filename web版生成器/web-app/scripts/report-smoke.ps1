$ErrorActionPreference = "Stop"
$OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$WebAppRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$ProjectRoot = Resolve-Path (Join-Path $WebAppRoot "..")
$WorkspaceRoot = Resolve-Path (Join-Path $ProjectRoot "..")
$ScriptsDir = Join-Path $ProjectRoot "core\scripts"
$TempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("st-report-smoke-" + [guid]::NewGuid().ToString("N"))
$KeepOutputs = $env:KEEP_SMOKE_OUTPUTS -eq "1"
$Succeeded = $false

New-Item -ItemType Directory -Path $TempRoot -Force | Out-Null

$PythonCandidates = @(
  $env:PYTHON_BIN,
  $env:CODEX_PYTHON_BIN,
  (Join-Path $env:USERPROFILE ".cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"),
  "python",
  "py"
) | Where-Object { $_ -and $_.Trim() }

function Assert-Condition($Condition, [string]$Message) {
  if (-not $Condition) {
    throw $Message
  }
}

function Assert-File([string]$Path, [string]$Label) {
  Assert-Condition (Test-Path -LiteralPath $Path) "$Label not found: $Path"
}

function Get-OneFile($Files, [scriptblock]$Predicate, [string]$Label) {
  $Match = @($Files | Where-Object $Predicate | Select-Object -First 1)
  Assert-Condition ($Match.Count -gt 0) "$Label fixture not found."
  return $Match[0].FullName
}

function Tail-Text([string]$Text, [int]$MaxLines = 40) {
  $Lines = $Text -split '\r?\n' | Where-Object { $_ }
  return ($Lines | Select-Object -Last $MaxLines) -join "`n"
}

function Invoke-PythonScript([string]$ScriptName, [string[]]$ArgsList) {
  $ScriptPath = Join-Path $ScriptsDir $ScriptName
  Assert-File $ScriptPath $ScriptName

  $LastFailure = ""
  foreach ($Candidate in $PythonCandidates) {
    $IsBare = $Candidate -in @("python", "py")
    if (-not $IsBare -and -not (Test-Path -LiteralPath $Candidate)) {
      continue
    }
    if ($IsBare -and -not (Get-Command $Candidate -ErrorAction SilentlyContinue)) {
      continue
    }

    $PrefixArgs = @()
    if ($Candidate -eq "py") {
      $PrefixArgs = @("-3")
    }

    $env:PYTHONIOENCODING = "utf-8"
    $env:PYTHONUTF8 = "1"
    Push-Location $ScriptsDir
    try {
      $Output = & $Candidate @PrefixArgs $ScriptPath @ArgsList 2>&1 | Out-String
      $ExitCode = $LASTEXITCODE
    } catch {
      $Output = $_.Exception.Message
      $ExitCode = -1
    } finally {
      Pop-Location
    }

    if ($ExitCode -eq 0) {
      return $Output
    }

    $LastFailure = @(
      "Python command failed: $Candidate, exit code $ExitCode",
      (Tail-Text $Output)
    ) -join "`n"
  }

  throw ($LastFailure -or "No available Python runtime.")
}

function Parse-Summary([string]$Stdout, [string]$Label) {
  $Line = ($Stdout -split '\r?\n' | Where-Object { $_.StartsWith("SUMMARY_JSON:") } | Select-Object -Last 1)
  Assert-Condition $Line "$Label did not return SUMMARY_JSON."
  return ($Line.Substring("SUMMARY_JSON:".Length) | ConvertFrom-Json)
}

function Assert-SummaryRowsPass($Summary, [string]$Label) {
  $Rows = @($Summary.rows)
  $BadRows = @($Rows | Where-Object { $_.status -ne "pass" })
  Assert-Condition ($BadRows.Count -eq 0) "$Label has failed check rows: $($BadRows.metric -join ', ')"

  if ($Summary.revenueTotalCheck) {
    Assert-Condition ($Summary.revenueTotalCheck.status -eq "pass") "$Label revenue total check failed."
  }
  if ($Summary.u8ControlCheck) {
    Assert-Condition ($Summary.u8ControlCheck.status -eq "pass") "$Label U8 check failed."
  }
}

function Test-FiniteNumber($Value) {
  $Number = [double]$Value
  return -not [double]::IsNaN($Number) -and -not [double]::IsInfinity($Number)
}

$RawDir = @(
  Get-ChildItem -LiteralPath $WorkspaceRoot -Directory |
    Where-Object { @(Get-ChildItem -LiteralPath $_.FullName -File -Filter "U8* 1*.xlsx" -ErrorAction SilentlyContinue).Count -gt 0 } |
    Select-Object -First 1
)
Assert-Condition ($RawDir.Count -gt 0) "Raw data directory not found."
$RawDir = $RawDir[0].FullName

$TemplateFiles = @(Get-ChildItem -LiteralPath (Join-Path $ProjectRoot "templates") -File -Filter "*.xlsx" | Sort-Object Length)
Assert-Condition ($TemplateFiles.Count -ge 4) "Template workbook fixtures are incomplete."

$Paths = @{
  Revenue = Get-OneFile (Get-ChildItem -LiteralPath $RawDir -File -Filter "*1-3*.xlsx") { $_.Extension -eq ".xlsx" } "Revenue"
  MonthlyTemplate = $TemplateFiles[1].FullName
  AccountMapping = $TemplateFiles[0].FullName
  DeptByMonthTemplate = $TemplateFiles[2].FullName
  AccumulatedTemplate = $TemplateFiles[-1].FullName
  EntityMapping = Join-Path $ProjectRoot "core\config\entity_mapping.yaml"
}

$Months = foreach ($Month in 1..3) {
  $U8Files = @(Get-ChildItem -LiteralPath $RawDir -File -Filter "U8* $Month*.xlsx" | Sort-Object Length -Descending)
  $PayrollFiles = @(
    Get-ChildItem -LiteralPath $RawDir -File -Filter "*-$Month*.xlsx" |
      Where-Object { $_.Name -notlike "U8*" -and $_.Name -notlike "*2026*" } |
      Sort-Object Length -Descending
  )
  Assert-Condition ($U8Files.Count -gt 0) "U8 fixture for month $Month not found."
  Assert-Condition ($PayrollFiles.Count -gt 0) "Payroll fixture for month $Month not found."
  @{
    Month = $Month
    U8 = $U8Files[0].FullName
    Payroll = $PayrollFiles[0].FullName
  }
}

function Build-MonthlyReports {
  $Outputs = @{}
  foreach ($Item in $Months) {
    $Month = [int]$Item.Month
    $Label = "month-$Month settlement"
    $Output = Join-Path $TempRoot ("2026-{0:00}-dept-settlement.xlsx" -f $Month)
    Write-Host "- Building $Label"
    $Stdout = Invoke-PythonScript "build_dept_monthly_from_files.py" @(
      "--year", "2026",
      "--month", "$Month",
      "--revenue", $Paths.Revenue,
      "--u8", $Item.U8,
      "--payroll", $Item.Payroll,
      "--template", $Paths.MonthlyTemplate,
      "--account-mapping", $Paths.AccountMapping,
      "--entity-mapping", $Paths.EntityMapping,
      "--output", $Output,
      "--summary-json"
    )
    Assert-File $Output $Label
    Assert-SummaryRowsPass (Parse-Summary $Stdout $Label) $Label
    $Outputs[$Month] = $Output
  }
  return $Outputs
}

function Build-DeptByMonth($MonthlyOutputs) {
  $Output = Join-Path $TempRoot "2026-01-03-dept-by-month.xlsx"
  Write-Host "- Building dept-by-month workbook"
  $Stdout = Invoke-PythonScript "build_dept_by_month_from_final.py" @(
    "--year", "2026",
    "--template", $Paths.DeptByMonthTemplate,
    "--output", $Output,
    "--summary-json",
    "--month1", $MonthlyOutputs[1],
    "--month2", $MonthlyOutputs[2],
    "--month3", $MonthlyOutputs[3]
  )
  Assert-File $Output "dept-by-month workbook"
  $Summary = Parse-Summary $Stdout "dept-by-month workbook"
  $Failed = @(@($Summary.monthChecks) | Where-Object { $_.month -le 3 -and $_.status -ne "pass" })
  Assert-Condition ($Failed.Count -eq 0) "Dept-by-month failed months: $($Failed.month -join ', ')"
}

function Build-Accumulated($MonthlyOutputs) {
  $Output = Join-Path $TempRoot "2026-01-03-accumulated.xlsx"
  Write-Host "- Building accumulated workbook"
  $Stdout = Invoke-PythonScript "build_accumulated_settlement_from_monthly.py" @(
    "--year", "2026",
    "--template", $Paths.AccumulatedTemplate,
    "--output", $Output,
    "--summary-json",
    "--month1", $MonthlyOutputs[1],
    "--month2", $MonthlyOutputs[2],
    "--month3", $MonthlyOutputs[3]
  )
  Assert-File $Output "accumulated workbook"
  $Summary = Parse-Summary $Stdout "accumulated workbook"
  Assert-Condition ($Summary.overview -and (Test-FiniteNumber $Summary.overview.publishAmount)) "Accumulated overview is missing."
  Assert-Condition ([int]$Summary.filledCells -gt 0) "Accumulated workbook did not fill cells."
}

function Build-Dashboard($MonthlyOutputs) {
  Write-Host "- Building dashboard data"
  $Stdout = Invoke-PythonScript "build_management_dashboard_from_monthly.py" @(
    "--year", "2026",
    "--template", $Paths.AccumulatedTemplate,
    "--summary-json",
    "--month1", $MonthlyOutputs[1],
    "--month2", $MonthlyOutputs[2],
    "--month3", $MonthlyOutputs[3]
  )
  $Summary = Parse-Summary $Stdout "dashboard data"
  Assert-Condition (@($Summary.months).Count -eq 3) "Dashboard month range is incorrect."
  Assert-Condition ($Summary.overview -and (Test-FiniteNumber $Summary.overview.publishAmount)) "Dashboard overview is missing."
  Assert-Condition (@($Summary.departments).Count -gt 0) "Dashboard departments are missing."
}

try {
  foreach ($Item in $Paths.GetEnumerator()) {
    Assert-File $Item.Value $Item.Key
  }
  foreach ($Item in $Months) {
    Assert-File $Item.U8 "U8 month $($Item.Month)"
    Assert-File $Item.Payroll "Payroll month $($Item.Month)"
  }

  Write-Host "Starting report smoke regression: 2026 months 1-3"
  $MonthlyOutputs = Build-MonthlyReports
  Build-DeptByMonth $MonthlyOutputs
  Build-Accumulated $MonthlyOutputs
  Build-Dashboard $MonthlyOutputs
  Write-Host "Report smoke regression passed."
  if ($KeepOutputs) {
    Write-Host "Output directory: $TempRoot"
  }
  $Succeeded = $true
} catch {
  Write-Error $_.Exception.Message
  Write-Error "Smoke temp directory: $TempRoot"
  exit 1
} finally {
  if (-not $KeepOutputs -and $Succeeded) {
    Remove-Item -LiteralPath $TempRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
}
