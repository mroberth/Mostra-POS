# Print-Agent — Agente Local de Impresión ESC/POS y Monitor Virtual

Agente local multiplataforma (**Linux y Windows**) de **Mostra** construido en **C# / .NET 8 Minimal API** con patrón **Sink desacoplado** y simulador visual embebido (sin Node ni Vite).

> `print-agent/server.php` se mantiene intacto como respaldo legacy v1. El nuevo agente .NET también expone los alias de compatibilidad `/health`, `/print` y `/drawer/open` para `frontend/src/shared/printing/printAdapter.ts`.

## Arquitectura

```text
print-agent/
├── PosCore.PrintAgent.sln
├── server.php                                      # Legacy PHP v1 (respaldo)
├── src/PosCore.PrintAgent/
│   ├── Program.cs                                  # Minimal API, CORS LAN, WebSockets y endpoints
│   ├── Models/                                     # Contratos JSON en español y estado del simulador
│   ├── Formatting/
│   │   ├── ThermalFormatter.cs                     # 42 cols / 32 cols, wrap estricto, decimal exacto (sin truncar montos)
│   │   ├── EscPosBuilder.cs                        # ESC @, ESC t (CP858/Latin1), ESC a, ESC E, GS !, GS V, ESC p
│   │   └── EscPosDecoder.cs                        # Decodificador real de bytes ESC/POS + volcado Hex
│   ├── Sinks/
│   │   ├── IPrinterSink.cs                         # Contrato listo para impresoras térmicas y fiscales futuras
│   │   ├── VirtualSink.cs                          # Decodifica bytes y transmite vía WebSocket a /monitor
│   │   ├── RawSink.cs                              # USB/Serial (/dev/usb/lp0, COM3), tcp://ip:9100 y Windows Spooler
│   │   └── PrinterStateStore.cs                    # Estado observable, historial (máx. 20) y hub WebSocket
│   └── wwwroot/monitor.html                        # UI embebida en el ensamblado (regla numérica, Hex y fallas)
└── tests/PosCore.PrintAgent.Tests/                 # Tests unitarios xUnit
```

## Ejecución

### Requisitos
- **.NET 8 SDK** (en Fedora/Linux puedes instalarlo en `~/.dotnet` con `dotnet-install.sh --channel 8.0`).

### Modo Virtual (desarrollo + monitor visual)
```bash
cd print-agent
PRINTER_MODE=virtual dotnet run --project src/PosCore.PrintAgent
```
Abre el monitor en: `http://127.0.0.1:9100/monitor`

### Modo Físico RAW (POS-58 / POS-80C)
```bash
# Linux USB/Serial
PRINTER_MODE=raw PRINTER_DEVICE=/dev/usb/lp0 dotnet run --project src/PosCore.PrintAgent

# Ethernet LAN (cualquier SO)
PRINTER_MODE=raw PRINTER_DEVICE=tcp://192.168.1.50:9100 dotnet run --project src/PosCore.PrintAgent

# Windows Spooler (sin renderizado gráfico)
set PRINTER_MODE=raw
set PRINTER_DEVICE=spooler:POS-80C
dotnet run --project src/PosCore.PrintAgent
```

### Variables de entorno
| Variable | Por defecto | Valores |
| :--- | :--- | :--- |
| `PRINTER_MODE` | `virtual` | `virtual` \| `raw` |
| `PRINTER_PROFILE` | `80mm_42col` | `80mm_42col` \| `58mm_32col` |
| `PRINTER_COLUMNS` | `42` | `42` \| `32` |
| `PRINTER_ENCODING` | `cp858` | `cp858` \| `latin1` |
| `PRINTER_DEVICE` | *(vacío)* | `/dev/usb/lp0`, `COM3`, `tcp://ip:9100`, `spooler:NOMBRE` |
| `PRINTER_HOST` | `127.0.0.1` | IP de escucha (`0.0.0.0` para exponer `/monitor` y `/escaner` en LAN) |
| `PRINTER_PORT` | `9100` | Puerto HTTP/WS |
| `PRINTER_BIND_LAN` | `false` | `true` para escuchar en `0.0.0.0` sin activar HTTPS |
| `SCANNER_HTTPS_ENABLED` | `false` | `true` para levantar listener HTTPS autofirmado (cámara en teléfonos LAN) |
| `SCANNER_HTTPS_PORT` | `9101` | Puerto HTTPS opcional del escáner |

## Endpoints

| Método | Ruta | Descripción |
| :--- | :--- | :--- |
| `GET` | `/monitor` | Simulador visual embebido (WebSocket, regla, Hex y fallas). |
| `GET` | `/escaner` | Simulador de lector de códigos de barras/QR/seriales (cámara `html5-qrcode` + disparo manual + QR LAN). |
| `GET` | `/ws` | Canal WebSocket en tiempo real (`init`, `estado`, `ticket`, `evento_hardware`, `codigo_escaneado`). |
| `GET` | `/api/escaner/info` | URLs LAN HTTP/HTTPS, QR de conexión y comando `adb reverse`. |
| `GET` | `/api/escaner/historial` | Últimas 30 lecturas recibidas por el escáner virtual. |
| `POST` | `/api/escaner/lectura` | Emite `{ codigo, formato, origen }` por WebSocket como `tipo: "codigo_escaneado"`. |
| `GET` | `/api/estado` | Estado actual del agente, modo sink, perfil, columnas, codificación y fallas. |
| `POST` | `/api/imprimir` | Recibe JSON en español (`ticket_venta`, `corte_parcial`, `cierre_caja`). Devuelve `503` si hay falla. |
| `POST` | `/api/cajon` | Envía pulso real RJ11 (`ESC p 0 25 250`). |
| `POST` | `/api/simulador/estado` | Cambia estado (`lista`, `sin_papel`, `tapa_abierta`, `desconectada`), ancho o codificación. |
| `GET` | `/api/historial` | Últimos 20 trabajos impresos en modo virtual. |
| `POST` | `/api/prueba` | Emite un ticket de prueba por el flujo completo (formateador → ESC/POS → Sink). |
| `GET` | `/health` | Alias de compatibilidad con `printAdapter.ts`. |
| `POST` | `/print` | Alias de compatibilidad (`{ mode, document }`). |
| `POST` | `/drawer/open` | Alias de compatibilidad para apertura de cajón. |

## Tests unitarios
```bash
cd print-agent
dotnet test
```

## Preparación para Impresoras Fiscales (SENIAT — Bixolon / TFHKA)
El contrato `IPrinterSink` permite añadir en una fase posterior un `FiscalSink` (por ejemplo `TfhkaNet.dll` o SDK nativo de Bixolon en Windows) sin modificar el formateador ni el frontend de Mostra.
