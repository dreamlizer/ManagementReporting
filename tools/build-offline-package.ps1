$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$sourceRoot = Join-Path $repoRoot "web版生成器"
$webAppRoot = Join-Path $sourceRoot "web-app"
$runtimeRoot = Join-Path $env:USERPROFILE ".cache\codex-runtimes\codex-primary-runtime\dependencies"
$nodeExe = Join-Path $runtimeRoot "node\bin\node.exe"
$pythonRoot = Join-Path $runtimeRoot "python"
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$packageRoot = Join-Path $repoRoot "交付版\盛拓传媒管理报表生成引擎-离线版-$stamp"
$programRoot = Join-Path $packageRoot "程序"
$appRoot = Join-Path $programRoot "web版生成器"
$targetWebApp = Join-Path $appRoot "web-app"
$targetRuntime = Join-Path $programRoot "runtime"
$targetAssets = Join-Path $programRoot "assets"
$sourceLogo = Join-Path $repoRoot "STlogo.png"

function Copy-Dir($source, $target) {
  if (!(Test-Path $source)) {
    throw "Missing source: $source"
  }
  New-Item -ItemType Directory -Path $target -Force | Out-Null
  Get-ChildItem -LiteralPath $source -Force | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $target -Recurse -Force
  }
}

function Remove-PythonCacheFiles($root) {
  if (!(Test-Path $root)) {
    return
  }

  Get-ChildItem -LiteralPath $root -Directory -Recurse -Force -Filter "__pycache__" -ErrorAction SilentlyContinue |
    Sort-Object FullName -Descending |
    ForEach-Object {
      Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue
    }

  Get-ChildItem -LiteralPath $root -File -Recurse -Force -ErrorAction SilentlyContinue |
    Where-Object { $_.Extension -in @(".pyc", ".pyo") } |
    ForEach-Object {
      Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue
    }
}

function Write-Utf8File($path, $content) {
  New-Item -ItemType Directory -Path (Split-Path -Parent $path) -Force | Out-Null
  [System.IO.File]::WriteAllText($path, $content, [System.Text.UTF8Encoding]::new($false))
}

function Write-Utf8BomFile($path, $content) {
  New-Item -ItemType Directory -Path (Split-Path -Parent $path) -Force | Out-Null
  [System.IO.File]::WriteAllText($path, $content, [System.Text.UTF8Encoding]::new($true))
}

function New-LauncherIcon($pngPath, $icoPath, $sourceLogoPath) {
  Add-Type -AssemblyName System.Drawing
  $size = 256
  $bitmap = [System.Drawing.Bitmap]::new($size, $size)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.Clear([System.Drawing.Color]::Transparent)

  $rect = [System.Drawing.RectangleF]::new(10, 10, 236, 236)
  $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
  $radius = 54
  $path.AddArc($rect.X, $rect.Y, $radius, $radius, 180, 90)
  $path.AddArc($rect.Right - $radius, $rect.Y, $radius, $radius, 270, 90)
  $path.AddArc($rect.Right - $radius, $rect.Bottom - $radius, $radius, $radius, 0, 90)
  $path.AddArc($rect.X, $rect.Bottom - $radius, $radius, $radius, 90, 90)
  $path.CloseFigure()

  $brush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
    $rect,
    [System.Drawing.Color]::FromArgb(255, 252, 253, 255),
    [System.Drawing.Color]::FromArgb(255, 230, 240, 252),
    45
  )
  $graphics.FillPath($brush, $path)

  $innerPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(120, 26, 95, 170), 3)
  $graphics.DrawPath($innerPen, $path)

  if (Test-Path $sourceLogoPath) {
    $source = [System.Drawing.Bitmap]::FromFile($sourceLogoPath)
    $minX = $source.Width
    $minY = $source.Height
    $maxX = 0
    $maxY = 0
    for ($y = 0; $y -lt $source.Height; $y += 1) {
      for ($x = 0; $x -lt $source.Width; $x += 1) {
        $pixel = $source.GetPixel($x, $y)
        $isWhite = $pixel.R -gt 244 -and $pixel.G -gt 244 -and $pixel.B -gt 244
        if (!$isWhite -and $pixel.A -gt 12) {
          if ($x -lt $minX) { $minX = $x }
          if ($y -lt $minY) { $minY = $y }
          if ($x -gt $maxX) { $maxX = $x }
          if ($y -gt $maxY) { $maxY = $y }
        }
      }
    }

    if ($maxX -gt $minX -and $maxY -gt $minY) {
      $crop = [System.Drawing.Rectangle]::new($minX, $minY, $maxX - $minX + 1, $maxY - $minY + 1)
      $target = [System.Drawing.RectangleF]::new(31, 20, 194, 216)
      $graphics.DrawImage($source, $target, $crop, [System.Drawing.GraphicsUnit]::Pixel)
    }
    $source.Dispose()
  } else {
    $font = [System.Drawing.Font]::new("Microsoft YaHei UI", 58, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $textBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 9, 84, 255))
    $format = [System.Drawing.StringFormat]::new()
    $format.Alignment = [System.Drawing.StringAlignment]::Center
    $format.LineAlignment = [System.Drawing.StringAlignment]::Center
    $graphics.DrawString("ST", $font, $textBrush, [System.Drawing.RectangleF]::new(34, 88, 188, 92), $format)
  }

  $bitmap.Save($pngPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $graphics.Dispose()
  $bitmap.Dispose()

  $png = [System.IO.File]::ReadAllBytes($pngPath)
  $header = New-Object byte[] 6
  $header[2] = 1
  $header[4] = 1
  $entry = New-Object byte[] 16
  $entry[0] = 0
  $entry[1] = 0
  $entry[2] = 0
  $entry[3] = 0
  $entry[4] = 1
  $entry[6] = 32
  [BitConverter]::GetBytes([UInt32]$png.Length).CopyTo($entry, 8)
  [BitConverter]::GetBytes([UInt32]22).CopyTo($entry, 12)
  [System.IO.File]::WriteAllBytes($icoPath, $header + $entry + $png)
}

function New-LauncherExe($exePath, $icoPath) {
  $cscCandidates = @(
    (Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319\csc.exe"),
    (Join-Path $env:WINDIR "Microsoft.NET\Framework\v4.0.30319\csc.exe")
  )
  $csc = $cscCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
  if (!$csc) {
    Write-Host "C# compiler not found; launcher exe will be skipped." -ForegroundColor Yellow
    return
  }

  $sourcePath = Join-Path ([System.IO.Path]::GetTempPath()) "st-report-launcher.cs"
  $source = @'
using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        string baseDir = AppDomain.CurrentDomain.BaseDirectory;
        string script = Path.Combine(baseDir, "程序", "launcher", "start.ps1");
        if (!File.Exists(script))
        {
            MessageBox.Show("启动文件缺失：\n" + script, "盛拓管理报表生成引擎", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }

        string systemRoot = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        string powershell = Path.Combine(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
        if (!File.Exists(powershell))
        {
            powershell = "powershell.exe";
        }

        ProcessStartInfo info = new ProcessStartInfo();
        info.FileName = powershell;
        info.Arguments = "-NoProfile -ExecutionPolicy Bypass -File \"" + script + "\"";
        info.WorkingDirectory = baseDir;
        info.UseShellExecute = true;
        Process.Start(info);
    }
}
'@
  [System.IO.File]::WriteAllText($sourcePath, $source, [System.Text.UTF8Encoding]::new($true))
  & $csc /nologo /target:winexe /reference:System.Windows.Forms.dll /win32icon:$icoPath /out:$exePath $sourcePath | Out-Null
  if (!(Test-Path $exePath)) {
    throw "Launcher exe was not created: $exePath"
  }
}

if (!(Test-Path $nodeExe)) {
  throw "Node runtime not found: $nodeExe"
}
if (!(Test-Path (Join-Path $pythonRoot "python.exe"))) {
  throw "Python runtime not found: $pythonRoot"
}
if (!(Test-Path (Join-Path $webAppRoot ".next\standalone\server.js"))) {
  Push-Location $webAppRoot
  try {
    npm run build
  } finally {
    Pop-Location
  }
}
if (!(Test-Path (Join-Path $webAppRoot ".next\standalone\server.js"))) {
  throw "Next standalone build not found after build."
}

New-Item -ItemType Directory -Path $packageRoot, $programRoot, $appRoot, $targetWebApp, $targetRuntime, $targetAssets -Force | Out-Null

Copy-Dir (Join-Path $webAppRoot ".next\standalone") $targetWebApp
Copy-Dir (Join-Path $webAppRoot ".next\static") (Join-Path $targetWebApp ".next\static")
Copy-Dir (Join-Path $webAppRoot "public") (Join-Path $targetWebApp "public")

Copy-Dir (Join-Path $sourceRoot "templates") (Join-Path $appRoot "templates")
Copy-Dir (Join-Path $sourceRoot "docs") (Join-Path $appRoot "docs")
Copy-Dir (Join-Path $sourceRoot "core") (Join-Path $appRoot "core")
Get-ChildItem -LiteralPath (Join-Path $appRoot "core") -Directory -Recurse -Filter "__pycache__" | Remove-Item -Recurse -Force

New-Item -ItemType Directory -Path (Join-Path $packageRoot "历史记录") -Force | Out-Null
Write-Utf8File (Join-Path $packageRoot "历史记录\README.txt") "这里会保存客户本机生成的历史记录。交付包默认不包含开发机上的历史文件。"

New-Item -ItemType Directory -Path (Join-Path $targetRuntime "node") -Force | Out-Null
Copy-Item -LiteralPath $nodeExe -Destination (Join-Path $targetRuntime "node\node.exe") -Force
$targetPythonRoot = Join-Path $targetRuntime "python"
Copy-Dir $pythonRoot $targetPythonRoot
Remove-PythonCacheFiles $targetPythonRoot

$launcherPng = Join-Path $targetAssets "launcher-logo.png"
$launcherIco = Join-Path $targetAssets "launcher-logo.ico"
New-LauncherIcon $launcherPng $launcherIco $sourceLogo

$startCmd = @'
@echo off
chcp 65001 >nul
set "BASE=%~dp0"
%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%BASE%程序\launcher\start.ps1"
if errorlevel 1 (
  echo.
  echo 启动失败，请把窗口里的错误信息截图发给维护人员。
  pause
)
'@
Write-Utf8File (Join-Path $packageRoot "备用启动-盛拓管理报表.cmd") $startCmd
New-LauncherExe (Join-Path $packageRoot "启动盛拓管理报表.exe") $launcherIco

$shortcutCmd = @'
@echo off
chcp 65001 >nul
set "BASE=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%BASE%程序\launcher\create-shortcut.ps1"
pause
'@
Write-Utf8File (Join-Path $packageRoot "创建桌面快捷方式.cmd") $shortcutCmd

New-Item -ItemType Directory -Path (Join-Path $programRoot "launcher") -Force | Out-Null

$startPs1 = @'
$ErrorActionPreference = "Stop"
$base = Split-Path -Parent $PSScriptRoot
$packageRoot = Split-Path -Parent $base
$webApp = Join-Path $base "web版生成器\web-app"
$node = Join-Path $base "runtime\node\node.exe"
$python = Join-Path $base "runtime\python\python.exe"
$serverEntry = Join-Path $webApp "server.js"
$logDir = Join-Path $base "logs"
$historyRoot = Join-Path $packageRoot "历史记录"
$logPath = Join-Path $logDir ("startup-" + (Get-Date -Format "yyyyMMdd-HHmmss") + ".log")
$transcriptStarted = $false
$port = 3218

function Test-LocalPortAvailable([int]$value) {
  $listener = $null
  try {
    $address = [System.Net.IPAddress]::Parse("127.0.0.1")
    $listener = New-Object System.Net.Sockets.TcpListener $address, $value
    $listener.Start()
    return $true
  } catch {
    return $false
  } finally {
    if ($listener) {
      $listener.Stop()
    }
  }
}

try {
  New-Item -ItemType Directory -Path $logDir -Force | Out-Null
  Start-Transcript -Path $logPath -Append | Out-Null
  $transcriptStarted = $true

  if (!(Test-Path $node)) { throw "Node 运行文件缺失：$node" }
  if (!(Test-Path $python)) { throw "Python 运行文件缺失：$python" }
  if (!(Test-Path $serverEntry)) { throw "Web 服务入口缺失：$serverEntry" }
  New-Item -ItemType Directory -Path $historyRoot -Force | Out-Null

  for ($candidate = 3218; $candidate -lt 3240; $candidate++) {
    if (Test-LocalPortAvailable $candidate) {
      $port = $candidate
      break
    }
  }

  $env:PYTHON_BIN = $python
  $env:PYTHONUTF8 = "1"
  $env:PYTHONIOENCODING = "utf-8"
  $env:ST_REPORT_HISTORY_ROOT = $historyRoot
  $env:NODE_ENV = "production"
  $env:PORT = "$port"
  $env:HOSTNAME = "127.0.0.1"

  $url = "http://127.0.0.1:$port"
  Write-Host ""
  Write-Host "盛拓传媒管理报表生成引擎正在启动..." -ForegroundColor Cyan
  Write-Host "本机地址：$url" -ForegroundColor Green
  Write-Host "启动日志：$logPath" -ForegroundColor DarkGray
  Write-Host "请不要关闭这个窗口；关闭窗口即停止程序。" -ForegroundColor Yellow
  Write-Host ""

  Start-Job -ScriptBlock {
    param($targetUrl)
    Start-Sleep -Seconds 3
    Start-Process $targetUrl
  } -ArgumentList $url | Out-Null

  Set-Location $webApp
  & $node $serverEntry
} catch {
  Write-Host ""
  Write-Host "启动失败：" -ForegroundColor Red
  Write-Host $_.Exception.Message -ForegroundColor Red
  Write-Host ""
  Write-Host "日志位置：$logPath" -ForegroundColor Yellow
  Write-Host "请把这个窗口截图，或把日志文件发给维护人员。" -ForegroundColor Yellow
  Read-Host "按回车键关闭窗口"
  exit 1
} finally {
  if ($transcriptStarted) {
    Stop-Transcript | Out-Null
  }
}
'@
Write-Utf8BomFile (Join-Path $programRoot "launcher\start.ps1") $startPs1

$shortcutPs1 = @'
$ErrorActionPreference = "Stop"
$packageRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$target = Join-Path $packageRoot "启动盛拓管理报表.exe"
$icon = Join-Path $packageRoot "程序\assets\launcher-logo.ico"
$desktop = [Environment]::GetFolderPath("Desktop")
$shortcutPath = Join-Path $desktop "盛拓传媒管理报表生成引擎.lnk"
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $target
$shortcut.WorkingDirectory = $packageRoot
$shortcut.IconLocation = $icon
$shortcut.Description = "启动盛拓传媒管理报表生成引擎"
$shortcut.Save()
Write-Host "已创建桌面快捷方式：$shortcutPath" -ForegroundColor Green
'@
Write-Utf8BomFile (Join-Path $programRoot "launcher\create-shortcut.ps1") $shortcutPs1

$readme = @'
盛拓传媒管理报表生成引擎｜离线版

启动方式
1. 双击“启动盛拓管理报表.exe”。
2. 程序会自动打开浏览器。
3. 使用期间不要关闭黑色启动窗口；关闭窗口即停止本机服务。

可选
- 如需桌面图标，双击“创建桌面快捷方式.cmd”。
- 如果 exe 被安全软件拦截，可双击“备用启动-盛拓管理报表.cmd”。

说明
- 本交付包为离线运行包，不需要 npm install，也不需要下载 Node 或 Python。
- “启动盛拓管理报表.exe”和桌面快捷方式带有定制 logo；Windows 的 .cmd 文件本身不能嵌入自定义图标，所以 CMD 仅作为备用入口。
- 模板与映射配置在“程序\web版生成器\templates”和“程序\web版生成器\core\config”中。
- 客户本机生成记录会保存在根目录的“历史记录”文件夹中，方便备份、迁移或清理。
- 请不要删除“程序”文件夹，否则启动文件无法运行。
- 启动失败时窗口不会直接消失，日志保存在“程序\logs”中。

注意
- Excel 文件建议使用正式保存后的 .xlsx。
- 如果来源文件是旧版 .xls，客户电脑可能需要本机 Office/Excel 对旧格式读取能力的支持。
'@
Write-Utf8BomFile (Join-Path $packageRoot "使用说明.txt") $readme

$manifest = [ordered]@{
  name = "盛拓传媒管理报表生成引擎"
  edition = "offline"
  createdAt = (Get-Date).ToString("s")
  startFile = "启动盛拓管理报表.exe"
  fallbackStartFile = "备用启动-盛拓管理报表.cmd"
  historyPath = "历史记录"
  appPath = "程序\web版生成器\web-app"
  node = "程序\runtime\node\node.exe"
  python = "程序\runtime\python\python.exe"
}
Write-Utf8File (Join-Path $programRoot "package-manifest.json") ($manifest | ConvertTo-Json -Depth 4)

$zipPath = "$packageRoot.zip"
Compress-Archive -LiteralPath $packageRoot -DestinationPath $zipPath -Force

$finalDir = Join-Path $repoRoot "交付版\最终交付-只发这个"
$finalZip = Join-Path $finalDir "盛拓传媒管理报表生成引擎-离线交付版.zip"
New-Item -ItemType Directory -Path $finalDir -Force | Out-Null
Copy-Item -LiteralPath $zipPath -Destination $finalZip -Force
$finalNote = @"
请交付这个压缩包：盛拓传媒管理报表生成引擎-离线交付版.zip

说明：
1. 解压后双击“启动盛拓管理报表.exe”，这是带 logo 的正式入口。
2. 不需要客户再安装 Node 或 Python。
3. 如需桌面图标，解压后双击“创建桌面快捷方式.cmd”。
4. 如果 exe 被安全软件拦截，可使用“备用启动-盛拓管理报表.cmd”。
5. 客户本机生成的历史记录会保存在交付包根目录的“历史记录”文件夹中。
6. 旧时间戳包仅为打包过程产物，以本目录中的压缩包为准。
"@
Write-Utf8BomFile (Join-Path $finalDir "交付说明.txt") $finalNote

Write-Host "PACKAGE_ROOT=$packageRoot"
Write-Host "PACKAGE_ZIP=$zipPath"
Write-Host "PACKAGE_FINAL_ZIP=$finalZip"
