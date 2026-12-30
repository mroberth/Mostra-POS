# Instalacion de `print-agent` en estaciones de caja (`PROD-06`)

Cada PC que tenga **impresora termica**, **gaveta RJ11** o **escaner virtual** corre su propio `print-agent` local en `http://127.0.0.1:9100`.

## 1. Compilar para distribucion

Desde una maquina con **.NET 8 SDK**:

```bash
cd print-agent
dotnet publish src/PosCore.PrintAgent -c Release -o dist-print-agent
```

*(Si la PC destino no tiene .NET 8 Runtime instalado, agrega `--self-contained true -r win-x64` para Windows o `-r linux-x64` para Linux.)*

## 2. Linux (`systemd`)

1. Copiar `dist-print-agent/` a `/opt/mostra-print-agent`.
2. Si usas impresora USB (`/dev/usb/lp0`), asegurar que el usuario pertenezca al grupo `lp`:
   ```bash
   sudo usermod -aG lp mostra
   ```
3. Copiar y ajustar [`mostra-print-agent.service`](mostra-print-agent.service) en `/etc/systemd/system/`.
4. Habilitar e iniciar:
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now mostra-print-agent
   ```

## 3. Windows (Spooler / Ethernet / COM)

1. Copiar `dist-print-agent/` y [`start-print-agent.ps1`](start-print-agent.ps1) a `C:\mostra-print-agent`.
2. Ajustar `$env:PRINTER_DEVICE`:
   - **USB con driver Windows:** `spooler:NOMBRE_EXACTO_DE_IMPRESORA` (ej. `spooler:POS-80C`).
   - **Ethernet LAN:** `tcp://192.168.1.50:9100`.
   - **Serial / COM:** `COM3`.
3. Ejecutar al inicio con **Programador de tareas** o **NSSM** (ver comentarios dentro del `.ps1`).

## 4. Verificar funcionamiento

- Estado JSON: `http://127.0.0.1:9100/health`
- Monitor visual / prueba de ticket: `http://127.0.0.1:9100/monitor`
- En **Mostra -> Gestion -> Configuracion -> Cajas y terminales**, verificar que la URL de este equipo sea `http://127.0.0.1:9100` y pulsar **`Probar`**.
- En **Caja (`/caja`)**, el indicador superior de impresora muestra en tiempo real si esta **en linea** (verde), **sin conexion** (ambar) o en modo **solo PDF**.
