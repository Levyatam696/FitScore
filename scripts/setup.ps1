# Prepara o ambiente de desenvolvimento no Windows (PowerShell 5.1+).
#   powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
# Requisitos: Python 3.12+ e Node.js 22+ (no PATH ou em .tools\node).
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
if (Test-Path "$raiz\.tools\node\node.exe") { $env:PATH = "$raiz\.tools\node;$env:PATH" }

Write-Host '== Backend (Python) ==' -ForegroundColor Cyan
Push-Location "$raiz\backend"
if (-not (Test-Path '.venv')) { python -m venv .venv }
.\.venv\Scripts\python.exe -m pip install --upgrade pip -q
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt -q
Pop-Location

Write-Host '== Frontend (Node) ==' -ForegroundColor Cyan
Push-Location "$raiz\frontend"
npm ci
npm run build
Pop-Location

Write-Host ''
Write-Host 'Pronto. Próximos passos:' -ForegroundColor Green
Write-Host '  1. Criar o administrador:  cd backend; .\.venv\Scripts\python.exe -m app.cli criar-admin --email voce@escola.br --nome "Seu Nome"'
Write-Host '  2. (opcional) Dados fictícios de demonstração:  .\.venv\Scripts\python.exe -m app.cli demo'
Write-Host '  3. Iniciar:  powershell -File scripts\iniciar.ps1   e abrir http://127.0.0.1:8000'
