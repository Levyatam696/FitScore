# Inicia o FitScore (API + aplicativo já compilado) em http://127.0.0.1:8000
#   powershell -ExecutionPolicy Bypass -File scripts\iniciar.ps1 [-Porta 8000] [-Rede]
# -Rede: aceita conexões de outros aparelhos da rede local (ex.: tablets na quadra).
#        Atenção: sem HTTPS o modo offline (service worker) só funciona em "localhost".
param([int]$Porta = 8000, [switch]$Rede)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path "$raiz\frontend\dist\index.html")) { throw 'Compile o frontend antes: cd frontend; npm run build (ou rode scripts\setup.ps1).' }
$hostIp = if ($Rede) { '0.0.0.0' } else { '127.0.0.1' }
Push-Location "$raiz\backend"
try {
  .\.venv\Scripts\python.exe -m uvicorn app.main:get_app --factory --host $hostIp --port $Porta
} finally { Pop-Location }
