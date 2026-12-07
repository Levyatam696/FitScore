# Roda todas as verificações: testes do backend, tipos + testes do frontend, build e ponta a ponta.
#   powershell -ExecutionPolicy Bypass -File scripts\testes.ps1 [-SemE2E]
param([switch]$SemE2E)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
if (Test-Path "$raiz\.tools\node\node.exe") { $env:PATH = "$raiz\.tools\node;$env:PATH" }
if (-not $env:PLAYWRIGHT_BROWSERS_PATH) { $env:PLAYWRIGHT_BROWSERS_PATH = "$raiz\.tools\ms-playwright" }
$falhas = @()

Push-Location "$raiz\backend"
Write-Host '== Backend: pytest ==' -ForegroundColor Cyan
.\.venv\Scripts\python.exe -m pytest; if ($LASTEXITCODE) { $falhas += 'pytest' }
Write-Host '== Backend: lint (ruff) ==' -ForegroundColor Cyan
.\.venv\Scripts\python.exe -m ruff check .; if ($LASTEXITCODE) { $falhas += 'ruff' }
Pop-Location

Push-Location "$raiz\frontend"
Write-Host '== Frontend: tipos ==' -ForegroundColor Cyan
npx tsc -b; if ($LASTEXITCODE) { $falhas += 'tsc' }
Write-Host '== Frontend: vitest ==' -ForegroundColor Cyan
npx vitest run; if ($LASTEXITCODE) { $falhas += 'vitest' }
Write-Host '== Frontend: build ==' -ForegroundColor Cyan
npx vite build; if ($LASTEXITCODE) { $falhas += 'build' }
if (-not $SemE2E) {
  Write-Host '== Ponta a ponta: Playwright ==' -ForegroundColor Cyan
  npx playwright test; if ($LASTEXITCODE) { $falhas += 'playwright' }
}
Pop-Location

if ($falhas.Count) { Write-Host "FALHOU: $($falhas -join ', ')" -ForegroundColor Red; exit 1 }
Write-Host 'Tudo certo.' -ForegroundColor Green
