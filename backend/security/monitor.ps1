# ============================================================================
# Monitor de seguridad de login — BotCRM (Windows / PowerShell)
#
# Muestra todo el historico del archivo y luego sigue los nuevos eventos en
# tiempo real, coloreados por tipo. El backend sigue escribiendo en el archivo
# mientras vos mirás (esto es solo lectura, no interfiere).
#
# Uso:  click derecho > "Ejecutar con PowerShell"
#   o:  powershell -ExecutionPolicy Bypass -File .\monitor.ps1
# ============================================================================

$ErrorActionPreference = 'SilentlyContinue'
$log = Join-Path $PSScriptRoot 'security-events.log'
if (-not (Test-Path $log)) { New-Item -ItemType File -Path $log -Force | Out-Null }

Write-Host ''
Write-Host '  Monitor de seguridad de login — BotCRM' -ForegroundColor Cyan
Write-Host '  Leyenda:  ' -NoNewline
Write-Host 'VIEW' -ForegroundColor DarkGray -NoNewline; Write-Host ' (vista)  ' -NoNewline
Write-Host 'OK' -ForegroundColor Green -NoNewline; Write-Host ' (exito)  ' -NoNewline
Write-Host 'FAIL' -ForegroundColor Yellow -NoNewline; Write-Host ' (fallo)  ' -NoNewline
Write-Host 'COOLDOWN' -ForegroundColor Magenta -NoNewline; Write-Host '  ' -NoNewline
Write-Host 'BAN' -ForegroundColor Red
Write-Host '  Ctrl+C para salir (el backend sigue registrando en el archivo).' -ForegroundColor DarkGray
Write-Host ('  ' + ('-' * 70)) -ForegroundColor DarkGray

Get-Content -Path $log -Wait -Encoding UTF8 | ForEach-Object {
  $line = $_
  if ([string]::IsNullOrWhiteSpace($line)) { return }
  $parts = $line -split '\|'
  $level = if ($parts.Length -ge 2) { $parts[1].Trim() } else { '' }
  switch ($level) {
    'BAN'      { Write-Host $line -ForegroundColor Red }
    'COOLDOWN' { Write-Host $line -ForegroundColor Magenta }
    'FAIL'     { Write-Host $line -ForegroundColor Yellow }
    'OK'       { Write-Host $line -ForegroundColor Green }
    'VIEW'     { Write-Host $line -ForegroundColor DarkGray }
    default    { Write-Host $line -ForegroundColor Gray }
  }
}
