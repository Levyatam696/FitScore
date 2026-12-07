# Usa ESTE PC como servidor do site publico do FitScore (Cloudflare), de graca.
#   powershell -ExecutionPolicy Bypass -File scripts\servidor-publico.ps1
#
# O que faz:
#   1. liga o servidor do FitScore (API + banco em data\fitscore.db) em http://127.0.0.1:8000;
#   2. abre um Cloudflare Tunnel gratuito (cloudflared, sem conta e sem abrir portas no roteador);
#   3. informa ao Worker do site o endereco do tunel (que muda a cada inicio) e o segredo do proxy.
# Deixe a janela aberta. Fechar (ou Ctrl+C) desliga o servidor: o site continua abrindo, mas login e
# cadastro mostram "Sem conexao com o servidor" ate o script ser iniciado de novo.
# Enquanto ele roda, use o app pelo site publico (o acesso direto a 127.0.0.1:8000 e recusado).
param(
  [int]$Porta = 8000,
  [string]$Site = 'https://fitscore.jlsa3.workers.dev'
)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
$env:PATH = "$raiz\.tools\node;$env:PATH"
$wrangler = "$raiz\frontend\node_modules\.bin\wrangler.cmd"
$config = "$raiz\wrangler.jsonc"
$python = "$raiz\backend\.venv\Scripts\python.exe"
$pastaCf = "$raiz\.tools\cloudflared"
$cloudflared = "$pastaCf\cloudflared.exe"
$dados = "$raiz\data"
$logTunel = "$dados\tunel.log"

function Write-Passo([string]$texto) { Write-Host "`n>> $texto" -ForegroundColor Cyan }

function New-Segredo {
  $bytes = New-Object byte[] 36
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

function Get-SegredoGuardado([string]$arquivo) {
  if (-not (Test-Path $arquivo)) { Set-Content -Path $arquivo -Value (New-Segredo) -Encoding ascii -NoNewline }
  (Get-Content $arquivo -Raw).Trim()
}

function Test-Url([string]$url) {
  try { (Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200 } catch { $false }
}

$script:publicouSite = $false
function Set-SegredoWorker([string]$nome, [string]$valor) {
  $ErrorActionPreference = 'Continue'  # avisos do wrangler no stderr nao devem interromper o script
  $saida = $valor | & $wrangler secret put $nome --config $config 2>&1 | Out-String
  if ($LASTEXITCODE -eq 0) { return }
  if (-not $script:publicouSite) {
    # A versao publicada do site ainda tem uma variavel comum com esse nome (wrangler.jsonc antigo) e a
    # Cloudflare recusa criar o segredo por cima. Publica a versao atual deste PC e tenta de novo.
    Write-Passo 'Atualizando a versao publicada do site (uma vez)...'
    Push-Location $raiz
    try { & $wrangler deploy --config $config } finally { Pop-Location }
    if ($LASTEXITCODE -ne 0) { throw 'Nao foi possivel publicar o site (veja as mensagens acima).' }
    $script:publicouSite = $true
    Set-SegredoWorker $nome $valor
    return
  }
  throw "Nao foi possivel gravar $nome no Worker:`n$saida"
}

foreach ($necessario in $python, $wrangler) {
  if (-not (Test-Path $necessario)) { throw "Nao encontrei $necessario. Rode antes: powershell -ExecutionPolicy Bypass -File scripts\setup.ps1" }
}
New-Item -ItemType Directory -Force $dados | Out-Null
if (Test-Url "http://127.0.0.1:$Porta/api/saude") {
  throw "Ja existe um servidor na porta $Porta (ex.: scripts\iniciar.ps1). Feche-o e rode este script de novo."
}

# 1. cloudflared (baixado uma vez, de github.com/cloudflare/cloudflared, so se a assinatura for da Cloudflare)
if (-not (Test-Path $cloudflared)) {
  Write-Passo 'Baixando o cloudflared (so na primeira vez)...'
  New-Item -ItemType Directory -Force $pastaCf | Out-Null
  $temporario = "$pastaCf\cloudflared.baixando"
  $ProgressPreference = 'SilentlyContinue'
  Invoke-WebRequest 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile $temporario -UseBasicParsing
  $assinatura = Get-AuthenticodeSignature $temporario
  if ($assinatura.Status -ne 'Valid' -or $assinatura.SignerCertificate.Subject -notmatch 'Cloudflare') {
    Remove-Item $temporario -Force
    throw "O arquivo baixado nao tem assinatura valida da Cloudflare ($($assinatura.Status)). Nada foi executado."
  }
  Move-Item $temporario $cloudflared -Force
}

# 2. login na Cloudflare (so na primeira vez: abre o navegador para autorizar)
$ErrorActionPreference = 'Continue'
$quem = & $wrangler whoami 2>&1 | Out-String
$ErrorActionPreference = 'Stop'
if ($quem -match 'not authenticated') {
  Write-Passo 'Entre na sua conta Cloudflare no navegador que vai abrir e clique em "Allow"...'
  & $wrangler login
  if ($LASTEXITCODE -ne 0) { throw 'Login na Cloudflare nao concluido.' }
}

# 3. segredos guardados em data\ (fora do Git)
$env:FITSCORE_AMBIENTE = 'producao'
$env:FITSCORE_SECRET_KEY = Get-SegredoGuardado "$dados\.secret_key"   # mesma chave do uso local: sessoes continuam validas
$env:FITSCORE_PROXY_SEGREDO = Get-SegredoGuardado "$dados\.proxy_segredo"

$servidor = $null; $tunel = $null
try {
  Write-Passo "Ligando o servidor do FitScore na porta $Porta..."
  $servidor = Start-Process $python -WorkingDirectory "$raiz\backend" -NoNewWindow -PassThru -ArgumentList @(
    '-m', 'uvicorn', 'app.main:get_app', '--factory', '--host', '127.0.0.1', '--port', "$Porta",
    '--proxy-headers', '--forwarded-allow-ips=*'
  )
  $pronto = $false
  for ($i = 0; $i -lt 60 -and -not $servidor.HasExited; $i++) {
    if (Test-Url "http://127.0.0.1:$Porta/api/saude") { $pronto = $true; break }
    Start-Sleep 1
  }
  if (-not $pronto) { throw 'O servidor nao iniciou (veja as mensagens acima).' }

  Write-Passo 'Abrindo o tunel da Cloudflare...'
  Remove-Item $logTunel, "$logTunel.saida" -ErrorAction SilentlyContinue
  $tunel = Start-Process $cloudflared -WindowStyle Hidden -PassThru -RedirectStandardError $logTunel -RedirectStandardOutput "$logTunel.saida" `
    -ArgumentList @('tunnel', '--no-autoupdate', '--url', "http://127.0.0.1:$Porta")
  $endereco = $null
  for ($i = 0; $i -lt 60 -and -not $tunel.HasExited; $i++) {
    Start-Sleep 1
    $texto = Get-Content $logTunel -Raw -ErrorAction SilentlyContinue
    if ($texto -match 'https://[a-z0-9-]+\.trycloudflare\.com') { $endereco = $Matches[0]; break }
  }
  if (-not $endereco) { throw "O tunel nao abriu. Detalhes em $logTunel" }
  Write-Host "   tunel: $endereco"

  Write-Passo 'Configurando o site para usar este PC...'
  Set-SegredoWorker 'FITSCORE_PROXY_SEGREDO' $env:FITSCORE_PROXY_SEGREDO
  Set-SegredoWorker 'FITSCORE_API_ORIGIN' $endereco

  Write-Passo 'Conferindo o site publico...'
  $ok = $false
  for ($i = 0; $i -lt 30; $i++) {
    if (Test-Url "$Site/api/saude") { $ok = $true; break }
    Start-Sleep 3
  }
  if (-not $ok) { Write-Warning "O site ainda nao respondeu pelo tunel; aguarde 1 minuto e teste $Site" }

  Write-Host "`n==============================================================" -ForegroundColor Green
  Write-Host " FitScore no ar: $Site" -ForegroundColor Green
  Write-Host ' Qualquer pessoa pode acessar pelo celular ou computador.' -ForegroundColor Green
  Write-Host ' NAO feche esta janela. Para desligar: Ctrl+C.' -ForegroundColor Green
  Write-Host "==============================================================`n" -ForegroundColor Green

  while (-not $servidor.HasExited -and -not $tunel.HasExited) { Start-Sleep 5 }
  if ($servidor.HasExited) { Write-Warning 'O servidor parou.' } else { Write-Warning "O tunel caiu (detalhes em $logTunel). Rode o script de novo." }
}
finally {
  foreach ($p in $tunel, $servidor) { if ($p -and -not $p.HasExited) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } }
  Write-Host "`nServidor desligado. O site mostra 'Sem conexao com o servidor' ate o script ser iniciado de novo."
}
