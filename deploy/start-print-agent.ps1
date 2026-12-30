# ==============================================================================
# Mostra — Script de inicio de print-agent (.NET 8) en Windows (PROD-06)
# ==============================================================================
# Uso manual:
#   powershell -ExecutionPolicy Bypass -File .\start-print-agent.ps1
#
# Para inicio automatico en Windows:
#   1. Publicar binario:
#      dotnet publish print-agent\src\PosCore.PrintAgent -c Release -o C:\mostra-print-agent
#   2. Registrar en Programador de tareas ("Al iniciar sesion" o "Al iniciar el equipo")
#      o como servicio de Windows con NSSM:
#      nssm install MostraPrintAgent "powershell.exe" "-ExecutionPolicy Bypass -File C:\mostra-print-agent\start-print-agent.ps1"
# ==============================================================================

$ErrorActionPreference = "Stop"

$env:PRINTER_MODE     = if ($env:PRINTER_MODE)     { $env:PRINTER_MODE }     else { "raw" }
# Ejemplos de PRINTER_DEVICE en Windows:
#   Spooler Windows: spooler:POS-80C
#   Ethernet LAN:    tcp://192.168.1.50:9100
#   Puerto COM:      COM3
$env:PRINTER_DEVICE   = if ($env:PRINTER_DEVICE)   { $env:PRINTER_DEVICE }   else { "spooler:POS-80C" }
$env:PRINTER_PROFILE  = if ($env:PRINTER_PROFILE)  { $env:PRINTER_PROFILE }  else { "80mm_42col" }
$env:PRINTER_COLUMNS  = if ($env:PRINTER_COLUMNS)  { $env:PRINTER_COLUMNS }  else { "42" }
$env:PRINTER_ENCODING = if ($env:PRINTER_ENCODING) { $env:PRINTER_ENCODING } else { "cp858" }
$env:PRINTER_HOST     = if ($env:PRINTER_HOST)     { $env:PRINTER_HOST }     else { "127.0.0.1" }
$env:PRINTER_PORT     = if ($env:PRINTER_PORT)     { $env:PRINTER_PORT }     else { "9100" }
$env:PRINTER_BIND_LAN = if ($env:PRINTER_BIND_LAN) { $env:PRINTER_BIND_LAN } else { "false" }

$dllPath = Join-Path $PSScriptRoot "PosCore.PrintAgent.dll"
if (-not (Test-Path $dllPath)) {
    Write-Error "No se encontro $dllPath. Ejecuta primero: dotnet publish src/PosCore.PrintAgent -c Release -o C:\mostra-print-agent"
    exit 1
}

Write-Host "Iniciando Mostra Print-Agent en http://$($env:PRINTER_HOST):$($env:PRINTER_PORT) (modo: $($env:PRINTER_MODE), dispositivo: $($env:PRINTER_DEVICE))"
dotnet $dllPath
