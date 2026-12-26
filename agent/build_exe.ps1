$ErrorActionPreference = "Stop"

$AgentDir = $PSScriptRoot
$RepoRoot = Split-Path -Parent $AgentDir
$VenvDir = Join-Path $AgentDir ".venv"
$VenvPython = Join-Path $VenvDir "Scripts\python.exe"
$Requirements = Join-Path $AgentDir "requirements-build.txt"
$EntryScript = Join-Path $AgentDir "khata_tray.py"
$DistDir = Join-Path $RepoRoot "dist"
$BuildDir = Join-Path $RepoRoot "build"

if (-not (Test-Path $VenvPython)) {
    Write-Host "Creating virtual environment at $VenvDir ..."
    & python -m venv $VenvDir
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to create virtual environment."
    }
}

Write-Host "Installing pinned build dependencies ..."
& $VenvPython -m pip install --disable-pip-version-check -r $Requirements
if ($LASTEXITCODE -ne 0) {
    throw "Failed to install build dependencies."
}

Write-Host "Building KhataSync.exe ..."
& $VenvPython -m PyInstaller `
    --noconfirm `
    --clean `
    --onefile `
    --windowed `
    --name KhataSync `
    --paths $AgentDir `
    --hidden-import pystray._win32 `
    --distpath $DistDir `
    --workpath $BuildDir `
    --specpath $BuildDir `
    $EntryScript
if ($LASTEXITCODE -ne 0) {
    throw "PyInstaller build failed."
}

$OutExe = Join-Path $DistDir "KhataSync.exe"
if (-not (Test-Path $OutExe)) {
    throw "Expected output not found: $OutExe"
}

$SizeMB = [Math]::Round((Get-Item $OutExe).Length / 1MB, 2)
Write-Host "Built $OutExe ($SizeMB MB)"
