$ErrorActionPreference = 'Stop'

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$OutDir = Join-Path $ScriptDir 'bin'
$OutExe = Join-Path $OutDir 'o-os-bridge.exe'

$NetDir = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319'
$Csc = Join-Path $NetDir 'csc.exe'
$WinMetaDir = 'C:\Windows\System32\WinMetadata'

if (-not (Test-Path $Csc)) {
    throw "64-bit C# compiler not found at $Csc"
}

if (-not (Test-Path $OutDir)) {
    New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
}

$CsFiles = Get-ChildItem -Path $ScriptDir -Filter '*.cs' | Sort-Object Name | ForEach-Object { $_.FullName }
if (-not $CsFiles -or $CsFiles.Count -eq 0) {
    throw "No .cs source files found in $ScriptDir"
}

$References = @(
    (Join-Path $NetDir 'System.dll'),
    (Join-Path $NetDir 'System.Core.dll'),
    (Join-Path $NetDir 'System.Drawing.dll'),
    (Join-Path $NetDir 'System.Windows.Forms.dll'),
    (Join-Path $NetDir 'System.Management.dll'),
    (Join-Path $NetDir 'System.Web.Extensions.dll'),
    (Join-Path $NetDir 'System.Runtime.dll'),
    (Join-Path $NetDir 'System.Runtime.WindowsRuntime.dll'),
    (Join-Path $NetDir 'System.Runtime.InteropServices.WindowsRuntime.dll'),
    (Join-Path $NetDir 'System.Threading.Tasks.dll'),
    (Join-Path $WinMetaDir 'Windows.Foundation.winmd'),
    (Join-Path $WinMetaDir 'Windows.Media.winmd'),
    (Join-Path $WinMetaDir 'Windows.Graphics.winmd'),
    (Join-Path $WinMetaDir 'Windows.Storage.winmd'),
    (Join-Path $WinMetaDir 'Windows.Globalization.winmd')
)

$ArgsList = New-Object System.Collections.Generic.List[string]
$ArgsList.Add('/nologo')
$ArgsList.Add('/target:exe')
$ArgsList.Add('/platform:x64')
$ArgsList.Add('/optimize+')
$ArgsList.Add('/unsafe')
$ArgsList.Add('/warn:4')
$ArgsList.Add('/warnaserror-')
$ArgsList.Add("/out:$OutExe")

foreach ($ref in $References) {
    if (Test-Path $ref) {
        $ArgsList.Add("/reference:$ref")
    } else {
        Write-Warning "Reference not found (skipping): $ref"
    }
}

foreach ($src in $CsFiles) {
    $ArgsList.Add($src)
}

Write-Host "[O-OS Bridge] Compiling $($CsFiles.Count) C# files with csc.exe (x64)..."
& $Csc @ArgsList
$ExitCode = $LASTEXITCODE

if ($ExitCode -ne 0) {
    throw "csc.exe compilation failed with exit code $ExitCode"
}

$FileInfo = Get-Item $OutExe
Write-Host "[O-OS Bridge] Built successfully: $($FileInfo.FullName) ($([Math]::Round($FileInfo.Length / 1KB, 1)) KB)"
