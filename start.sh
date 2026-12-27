#!/usr/bin/env bash
# ==============================================================================
# Mostra — Lanzador único del entorno de desarrollo
# Enciende Backend (PHP 8.5), Frontend (Vite/React) y Print-Agent (.NET 8:
# impresora virtual /monitor + escáner virtual /escaner) en una sola terminal.
# ==============================================================================

set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$SCRIPT_DIR/backend"
FRONTEND_DIR="$SCRIPT_DIR/frontend"
PRINT_AGENT_DIR="$SCRIPT_DIR/print-agent"

# Carpeta temporal para PIDs y logs (no ensucia el repositorio)
RUNTIME_DIR="${XDG_RUNTIME_DIR:-/tmp}/mostra-dev-$(id -u)"
LOG_DIR="$RUNTIME_DIR/logs"
PID_DIR="$RUNTIME_DIR/pids"
mkdir -p "$LOG_DIR" "$PID_DIR"
chmod 700 "$RUNTIME_DIR" 2>/dev/null || true

# Configuración por defecto
MODE_LAN=false
MODE_HTTPS=false
AUTO_OPEN=false
NO_BUILD=false
PRINTER_MODE="virtual"
PRINTER_DEVICE=""
ACTION="start"

API_PORT=8000
WEB_PORT=5173
PRINT_PORT=9100
SCANNER_HTTPS_PORT=9101

# Colores ANSI (se desactivan si NO_COLOR está definido o stdout no es TTY)
if [[ -t 1 && -z "${NO_COLOR:-}" ]]; then
  C_RESET='\033[0m'
  C_BOLD='\033[1m'
  C_DIM='\033[2m'
  C_CYAN='\033[36m'
  C_TEAL='\033[38;5;43m'
  C_GREEN='\033[32m'
  C_YELLOW='\033[33m'
  C_RED='\033[31m'
  C_BLUE='\033[34m'
else
  C_RESET=''
  C_BOLD=''
  C_DIM=''
  C_CYAN=''
  C_TEAL=''
  C_GREEN=''
  C_YELLOW=''
  C_RED=''
  C_BLUE=''
fi

# Estado de procesos en ejecución
BACKEND_PID=""
FRONTEND_PID=""
PRINT_PID=""
CLEANED_UP=false

# ==============================================================================
# Utilidades de salida
# ==============================================================================
info()  { printf "%b[i]%b %s\n" "$C_CYAN" "$C_RESET" "$1"; }
ok()    { printf "%b[✓]%b %s\n" "$C_GREEN" "$C_RESET" "$1"; }
warn()  { printf "%b[!]%b %s\n" "$C_YELLOW" "$C_RESET" "$1"; }
err()   { printf "%b[✗]%b %s\n" "$C_RED" "$C_RESET" "$1" >&2; }

show_help() {
  cat <<EOF
Mostra — Lanzador único del entorno local

Uso:
  ./start.sh [opciones]
  ./start.sh status          Muestra el estado de los servicios
  ./start.sh stop            Detiene todos los servicios de Mostra

Opciones:
  --lan                      Expone Backend, Frontend, Impresora y Escáner en la red LAN (0.0.0.0)
  --https                    Implica --lan y habilita HTTPS (:9101) para cámara en teléfonos
  --open                     Abre automáticamente Mostra, /monitor y /escaner en el navegador
  --no-build                 Ejecuta print-agent sin recompilar (más rápido si ya compiló)
  --raw <dispositivo>        Usa impresora física en modo RAW (ej. /dev/usb/lp0 o tcp://ip:9100)
  -h, --help                 Muestra esta ayuda

Ejemplos:
  ./start.sh                 Arranque local completo (front + back + impresora + escáner)
  ./start.sh --open          Arranque local y abre las pestañas en el navegador
  ./start.sh --https         Arranque listo para escanear desde el teléfono por Wi-Fi
  ./start.sh stop            Apaga cualquier instancia activa en segundo plano
EOF
}

# ==============================================================================
# Parseo de argumentos
# ==============================================================================
parse_args() {
  while [[ $# -gt 0 ]]; do
    case "$1" in
      start)
        ACTION="start"
        shift
        ;;
      stop)
        ACTION="stop"
        shift
        ;;
      status)
        ACTION="status"
        shift
        ;;
      --lan)
        MODE_LAN=true
        shift
        ;;
      --https)
        MODE_LAN=true
        MODE_HTTPS=true
        shift
        ;;
      --open)
        AUTO_OPEN=true
        shift
        ;;
      --no-build)
        NO_BUILD=true
        shift
        ;;
      --raw)
        if [[ $# -lt 2 || -z "${2:-}" ]]; then
          err "La opción --raw requiere un dispositivo (ej. /dev/usb/lp0 o tcp://192.168.1.50:9100)."
          exit 1
        fi
        PRINTER_MODE="raw"
        PRINTER_DEVICE="$2"
        shift 2
        ;;
      -h|--help)
        show_help
        exit 0
        ;;
      *)
        err "Opción desconocida: $1"
        echo "Usa ./start.sh --help para ver las opciones disponibles."
        exit 1
        ;;
    esac
  done
}

# ==============================================================================
# Helpers de red, entorno y procesos
# ==============================================================================
read_env_value() {
  local file="$1"
  local key="$2"
  local default="$3"
  if [[ ! -f "$file" ]]; then
    echo "$default"
    return
  fi
  local line
  line="$(grep -E "^[[:space:]]*${key}=" "$file" | tail -n 1 || true)"
  if [[ -z "$line" ]]; then
    echo "$default"
    return
  fi
  local val="${line#*=}"
  # Quitar comillas envolventes y retornos CR
  val="${val%$'\r'}"
  val="${val#\"}"
  val="${val%\"}"
  val="${val#\'}"
  val="${val%\'}"
  echo "${val:-$default}"
}

detect_lan_ip() {
  local ip_addr=""
  if command -v ip >/dev/null 2>&1; then
    ip_addr="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src") {print $(i+1); exit}}' || true)"
  fi
  if [[ -z "$ip_addr" ]] && command -v hostname >/dev/null 2>&1; then
    ip_addr="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
  fi
  echo "${ip_addr:-127.0.0.1}"
}

port_is_open() {
  local host="$1"
  local port="$2"
  if (exec 3<>"/dev/tcp/${host}/${port}") >/dev/null 2>&1; then
    return 0
  fi
  if [[ "$host" == "127.0.0.1" || "$host" == "localhost" ]] && command -v ss >/dev/null 2>&1; then
    if ss -tlnH "sport = :${port}" 2>/dev/null | grep -q .; then
      return 0
    fi
  fi
  return 1
}

find_port_owner() {
  local port="$1"
  if command -v ss >/dev/null 2>&1; then
    ss -tlnp "sport = :${port}" 2>/dev/null | awk 'NR>1 {print $6}' | head -n 1 || true
  elif command -v lsof >/dev/null 2>&1; then
    lsof -iTCP:"${port}" -sTCP:LISTEN -n -P 2>/dev/null | awk 'NR==2 {print $1 "(pid " $2 ")"}' || true
  fi
}

http_status_code() {
  local url="$1"
  curl -s -o /dev/null -w "%{http_code}" --max-time 2 "$url" 2>/dev/null || echo "000"
}

open_url() {
  local url="$1"
  if command -v xdg-open >/dev/null 2>&1; then
    nohup xdg-open "$url" >/dev/null 2>&1 &
  elif command -v open >/dev/null 2>&1; then
    nohup open "$url" >/dev/null 2>&1 &
  else
    warn "No se encontró 'xdg-open'. Abre manualmente: $url"
  fi
}

resolve_dotnet() {
  if command -v dotnet >/dev/null 2>&1; then
    DOTNET_BIN="$(command -v dotnet)"
  elif [[ -x "$HOME/.dotnet/dotnet" ]]; then
    DOTNET_BIN="$HOME/.dotnet/dotnet"
    export DOTNET_ROOT="$HOME/.dotnet"
    export PATH="$HOME/.dotnet:$PATH"
  else
    DOTNET_BIN=""
  fi
}

pid_alive() {
  local pid="$1"
  [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null
}

read_pid_file() {
  local name="$1"
  local file="$PID_DIR/${name}.pid"
  if [[ -f "$file" ]]; then
    cat "$file" 2>/dev/null || true
  fi
}

save_pid_file() {
  local name="$1"
  local pid="$2"
  echo "$pid" > "$PID_DIR/${name}.pid"
}

remove_pid_file() {
  local name="$1"
  rm -f "$PID_DIR/${name}.pid"
}

stop_process_group() {
  local name="$1"
  local pid="$2"
  if [[ -z "$pid" ]]; then
    remove_pid_file "$name"
    return
  fi

  if pid_alive "$pid"; then
    # Detener todo el grupo de procesos (npm->vite, dotnet->PrintAgent, php)
    kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
    local waited=0
    while pid_alive "$pid" && [[ $waited -lt 30 ]]; do
      sleep 0.1
      waited=$((waited + 1))
    done
    if pid_alive "$pid"; then
      kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
    fi
  fi
  remove_pid_file "$name"
}

# ==============================================================================
# Validaciones previas
# ==============================================================================
check_prerequisites() {
  local missing=false

  if ! command -v php >/dev/null 2>&1; then
    err "No se encontró 'php' en el sistema."
    missing=true
  fi

  if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
    err "No se encontró 'node' o 'npm' en el sistema."
    missing=true
  fi

  resolve_dotnet
  if [[ -z "$DOTNET_BIN" ]]; then
    err "No se encontró '.NET 8 SDK' (ni en PATH ni en ~/.dotnet/dotnet)."
    missing=true
  fi

  if ! command -v curl >/dev/null 2>&1; then
    err "No se encontró 'curl' (necesario para verificar que los servicios respondan)."
    missing=true
  fi

  if [[ ! -f "$BACKEND_DIR/vendor/autoload.php" ]]; then
    err "Falta backend/vendor/autoload.php. Ejecuta: cd backend && composer install"
    missing=true
  fi

  if [[ ! -d "$FRONTEND_DIR/node_modules" ]]; then
    err "Falta frontend/node_modules. Ejecuta: cd frontend && npm install"
    missing=true
  fi

  if [[ ! -d "$PRINT_AGENT_DIR/src/PosCore.PrintAgent" ]]; then
    err "No se encontró el proyecto print-agent/src/PosCore.PrintAgent."
    missing=true
  fi

  if [[ "$NO_BUILD" == true ]]; then
    if [[ ! -f "$PRINT_AGENT_DIR/src/PosCore.PrintAgent/bin/Debug/net8.0/PosCore.PrintAgent.dll" ]]; then
      warn "No hay compilación previa de print-agent; se compilará automáticamente."
      NO_BUILD=false
    fi
  fi

  if [[ "$missing" == true ]]; then
    exit 1
  fi
}

check_mariadb() {
  local env_file="$BACKEND_DIR/.env"
  [[ -f "$env_file" ]] || env_file="$BACKEND_DIR/.env.example"
  local db_host db_port
  db_host="$(read_env_value "$env_file" "DB_HOST" "127.0.0.1")"
  db_port="$(read_env_value "$env_file" "DB_PORT" "3306")"

  if port_is_open "$db_host" "$db_port"; then
    ok "MariaDB disponible en ${db_host}:${db_port}"
  else
    warn "MariaDB no responde en ${db_host}:${db_port}."
    if [[ "$db_host" == "127.0.0.1" || "$db_host" == "localhost" ]]; then
      warn "Si está instalado localmente, inícialo con: sudo systemctl start mariadb"
    fi
  fi
}

check_ports_free() {
  local ports=("$API_PORT" "$WEB_PORT" "$PRINT_PORT")
  if [[ "$MODE_HTTPS" == true ]]; then
    ports+=("$SCANNER_HTTPS_PORT")
  fi

  local busy=false
  local port owner
  for port in "${ports[@]}"; do
    if port_is_open "127.0.0.1" "$port"; then
      owner="$(find_port_owner "$port")"
      if [[ -n "$owner" ]]; then
        err "El puerto ${port} ya está ocupado por: ${owner}"
      else
        err "El puerto ${port} ya está ocupado."
      fi
      busy=true
    fi
  done

  if [[ "$busy" == true ]]; then
    echo ""
    info "Si es una ejecución anterior de Mostra, deténla con: ./start.sh stop"
    exit 1
  fi
}

# ==============================================================================
# Arranque de servicios
# ==============================================================================
start_backend() {
  local bind_host="127.0.0.1"
  [[ "$MODE_LAN" == true ]] && bind_host="0.0.0.0"

  local log_file="$LOG_DIR/backend.log"
  : > "$log_file"
  setsid bash -c 'cd "$1" && shift && exec "$@"' _ \
    "$BACKEND_DIR" \
    php -S "${bind_host}:${API_PORT}" -t public public/index.php \
    >"$log_file" 2>&1 < /dev/null &
  BACKEND_PID=$!
  save_pid_file "backend" "$BACKEND_PID"
}

start_frontend() {
  local log_file="$LOG_DIR/frontend.log"
  : > "$log_file"
  local vite_args=("--port" "$WEB_PORT" "--strictPort")
  if [[ "$MODE_LAN" == true ]]; then
    vite_args+=("--host" "0.0.0.0")
  fi
  setsid bash -c 'cd "$1" && shift && exec "$@"' _ \
    "$FRONTEND_DIR" \
    npm run dev -- "${vite_args[@]}" \
    >"$log_file" 2>&1 < /dev/null &
  FRONTEND_PID=$!
  save_pid_file "frontend" "$FRONTEND_PID"
}

start_print_agent() {
  local log_file="$LOG_DIR/print-agent.log"
  : > "$log_file"

  local bind_lan="false"
  local https_enabled="false"
  local host_val="127.0.0.1"
  if [[ "$MODE_LAN" == true ]]; then
    bind_lan="true"
    host_val="0.0.0.0"
  fi
  if [[ "$MODE_HTTPS" == true ]]; then
    https_enabled="true"
  fi

  local env_args=(
    "PRINTER_MODE=${PRINTER_MODE}"
    "PRINTER_HOST=${host_val}"
    "PRINTER_PORT=${PRINT_PORT}"
    "PRINTER_BIND_LAN=${bind_lan}"
    "SCANNER_HTTPS_ENABLED=${https_enabled}"
    "SCANNER_HTTPS_PORT=${SCANNER_HTTPS_PORT}"
  )
  if [[ -n "$PRINTER_DEVICE" ]]; then
    env_args+=("PRINTER_DEVICE=${PRINTER_DEVICE}")
  fi

  local dotnet_args=("run" "--project" "src/PosCore.PrintAgent")
  if [[ "$NO_BUILD" == true ]]; then
    dotnet_args+=("--no-build")
  fi

  setsid bash -c 'cd "$1" && shift && exec "$@"' _ \
    "$PRINT_AGENT_DIR" \
    env "${env_args[@]}" "$DOTNET_BIN" "${dotnet_args[@]}" \
    >"$log_file" 2>&1 < /dev/null &
  PRINT_PID=$!
  save_pid_file "print-agent" "$PRINT_PID"
}

wait_for_service() {
  local label="$1"
  local url="$2"
  local pid="$3"
  local log_file="$4"
  local timeout_sec="$5"
  local allow_503="${6:-false}"

  local start_ts now elapsed code
  start_ts="$(date +%s)"
  while true; do
    if ! pid_alive "$pid"; then
      echo ""
      err "${label} se detuvo inesperadamente. Últimas líneas del log (${log_file}):"
      tail -n 20 "$log_file" 2>/dev/null || true
      return 1
    fi

    code="$(http_status_code "$url")"
    if [[ "$code" =~ ^(200|204|301|302|304)$ ]]; then
      printf "\r"
      ok "${label} listo (${url})"
      return 0
    fi
    if [[ "$allow_503" == true && "$code" == "503" ]]; then
      printf "\r"
      warn "${label} activo, pero sin conexión a MariaDB (${url})"
      return 0
    fi

    now="$(date +%s)"
    elapsed=$((now - start_ts))
    if [[ $elapsed -ge $timeout_sec ]]; then
      echo ""
      err "${label} tardó más de ${timeout_sec}s en responder. Revisa: ${log_file}"
      tail -n 20 "$log_file" 2>/dev/null || true
      return 1
    fi

    printf "\r%b[...]%b Esperando a %s (%ss)..." "$C_DIM" "$C_RESET" "$label" "$elapsed"
    sleep 0.4
  done
}

# ==============================================================================
# Panel de resumen y utilidades interactivas
# ==============================================================================
print_banner() {
  printf "\n%b%b" "$C_BOLD" "$C_TEAL"
  cat <<'EOF'
  __  __           _
 |  \/  | ___  ___| |_ _ __ __ _
 | |\/| |/ _ \/ __| __| '__/ _` |
 | |  | | (_) \__ \ |_| | | (_| |
 |_|  |_|\___/|___/\__|_|  \__,_|
EOF
  printf "%b  Entorno de desarrollo · DMR Stack%b\n\n" "$C_DIM" "$C_RESET"
}

print_dashboard() {
  local lan_ip=""
  [[ "$MODE_LAN" == true ]] && lan_ip="$(detect_lan_ip)"

  printf "\n%b──────────────────────────────────────────────────────────────%b\n" "$C_DIM" "$C_RESET"
  printf "%b%b  SERVICIOS ACTIVOS%b\n" "$C_BOLD" "$C_GREEN" "$C_RESET"
  printf "%b──────────────────────────────────────────────────────────────%b\n" "$C_DIM" "$C_RESET"
  printf "  %bFrontend (POS)%b        http://localhost:%s\n" "$C_BOLD" "$C_RESET" "$WEB_PORT"
  printf "  %bBackend (API REST)%b    http://127.0.0.1:%s/api/health\n" "$C_BOLD" "$C_RESET" "$API_PORT"
  printf "  %bImpresora virtual%b     http://127.0.0.1:%s/monitor   %b(%s)%b\n" "$C_BOLD" "$C_RESET" "$PRINT_PORT" "$C_DIM" "$PRINTER_MODE" "$C_RESET"
  printf "  %bEscáner virtual%b       http://127.0.0.1:%s/escaner\n" "$C_BOLD" "$C_RESET" "$PRINT_PORT"

  if [[ "$MODE_LAN" == true && -n "$lan_ip" ]]; then
    printf "\n  %bRed local (LAN):%b\n" "$C_CYAN" "$C_RESET"
    printf "    Frontend            http://%s:%s\n" "$lan_ip" "$WEB_PORT"
    printf "    Escáner (HTTP)      http://%s:%s/escaner\n" "$lan_ip" "$PRINT_PORT"
    if [[ "$MODE_HTTPS" == true ]]; then
      printf "    Escáner (HTTPS cam) https://%s:%s/escaner\n" "$lan_ip" "$SCANNER_HTTPS_PORT"
    fi
  fi

  printf "%b──────────────────────────────────────────────────────────────%b\n" "$C_DIM" "$C_RESET"
  printf "  %bLogs:%b %s\n" "$C_DIM" "$C_RESET" "$LOG_DIR"
  if [[ -t 0 ]]; then
    printf "\n  %bAtajos:%b  %b[1]%b Abrir POS   %b[2]%b Abrir Impresora   %b[3]%b Abrir Escáner\n" \
      "$C_BOLD" "$C_RESET" "$C_TEAL" "$C_RESET" "$C_TEAL" "$C_RESET" "$C_TEAL" "$C_RESET"
    printf "           %b[t]%b Ticket prueba   %b[l]%b Ver logs   %b[r]%b Reiniciar   %b[q]%b Salir\n" \
      "$C_TEAL" "$C_RESET" "$C_TEAL" "$C_RESET" "$C_TEAL" "$C_RESET" "$C_RED" "$C_RESET"
  else
    printf "\n  %bPresiona Ctrl+C o ejecuta './start.sh stop' para apagar todo.%b\n" "$C_DIM" "$C_RESET"
  fi
  printf "%b──────────────────────────────────────────────────────────────%b\n\n" "$C_DIM" "$C_RESET"
}

send_test_ticket() {
  local response
  response="$(curl -s -w "\n%{http_code}" -X POST "http://127.0.0.1:${PRINT_PORT}/api/prueba" --max-time 5 2>/dev/null || true)"
  local code
  code="$(echo "$response" | tail -n 1)"
  if [[ "$code" == "200" ]]; then
    ok "Ticket de prueba enviado al monitor (http://127.0.0.1:${PRINT_PORT}/monitor)."
  else
    err "No se pudo enviar el ticket de prueba (HTTP ${code:-000})."
  fi
}

show_recent_logs() {
  printf "\n%b── Backend (últimas 12 líneas) ──%b\n" "$C_CYAN" "$C_RESET"
  tail -n 12 "$LOG_DIR/backend.log" 2>/dev/null || echo "(sin registros)"
  printf "\n%b── Frontend (últimas 12 líneas) ──%b\n" "$C_CYAN" "$C_RESET"
  tail -n 12 "$LOG_DIR/frontend.log" 2>/dev/null || echo "(sin registros)"
  printf "\n%b── Print-Agent / Escáner (últimas 12 líneas) ──%b\n" "$C_CYAN" "$C_RESET"
  tail -n 12 "$LOG_DIR/print-agent.log" 2>/dev/null || echo "(sin registros)"
  echo ""
}

check_running_health() {
  local failed=false
  if [[ -n "$BACKEND_PID" ]] && ! pid_alive "$BACKEND_PID"; then
    err "Backend (PHP) se detuvo inesperadamente."
    tail -n 12 "$LOG_DIR/backend.log" 2>/dev/null || true
    BACKEND_PID=""
    failed=true
  fi
  if [[ -n "$FRONTEND_PID" ]] && ! pid_alive "$FRONTEND_PID"; then
    err "Frontend (Vite) se detuvo inesperadamente."
    tail -n 12 "$LOG_DIR/frontend.log" 2>/dev/null || true
    FRONTEND_PID=""
    failed=true
  fi
  if [[ -n "$PRINT_PID" ]] && ! pid_alive "$PRINT_PID"; then
    err "Print-Agent (.NET) se detuvo inesperadamente."
    tail -n 12 "$LOG_DIR/print-agent.log" 2>/dev/null || true
    PRINT_PID=""
    failed=true
  fi
  [[ "$failed" == false ]]
}

restart_all() {
  info "Reiniciando todos los servicios..."
  stop_process_group "backend" "$BACKEND_PID"
  stop_process_group "frontend" "$FRONTEND_PID"
  stop_process_group "print-agent" "$PRINT_PID"
  BACKEND_PID=""
  FRONTEND_PID=""
  PRINT_PID=""
  sleep 0.5
  launch_and_wait || true
  print_dashboard
}

# ==============================================================================
# Limpieza y subcomandos stop / status
# ==============================================================================
cleanup() {
  if [[ "$CLEANED_UP" == true ]]; then
    return
  fi
  CLEANED_UP=true

  echo ""
  info "Apagando servicios de Mostra..."
  stop_process_group "frontend" "$FRONTEND_PID"
  stop_process_group "print-agent" "$PRINT_PID"
  stop_process_group "backend" "$BACKEND_PID"
  ok "Todo apagado correctamente."
}

cmd_stop() {
  local bpid fpid ppid
  bpid="$(read_pid_file "backend")"
  fpid="$(read_pid_file "frontend")"
  ppid="$(read_pid_file "print-agent")"

  if [[ -z "$bpid" && -z "$fpid" && -z "$ppid" ]]; then
    info "No hay PIDs registrados en ${PID_DIR}."
  else
    stop_process_group "frontend" "$fpid"
    stop_process_group "print-agent" "$ppid"
    stop_process_group "backend" "$bpid"
    ok "Servicios registrados detenidos."
  fi

  # Verificar si algún puerto quedó aún abierto por otro proceso
  local p
  for p in "$API_PORT" "$WEB_PORT" "$PRINT_PORT" "$SCANNER_HTTPS_PORT"; do
    if port_is_open "127.0.0.1" "$p"; then
      warn "El puerto ${p} sigue ocupado por un proceso externo: $(find_port_owner "$p")"
    fi
  done
}

print_status() {
  local api_code web_code print_code
  api_code="$(http_status_code "http://127.0.0.1:${API_PORT}/api/health")"
  web_code="$(http_status_code "http://127.0.0.1:${WEB_PORT}")"
  if [[ "$web_code" == "000" ]]; then
    web_code="$(http_status_code "http://localhost:${WEB_PORT}")"
  fi
  print_code="$(http_status_code "http://127.0.0.1:${PRINT_PORT}/api/estado")"

  echo ""
  if [[ "$api_code" == "200" ]]; then
    ok "Backend API      : activo (http://127.0.0.1:${API_PORT}/api/health)"
  elif [[ "$api_code" == "503" ]]; then
    warn "Backend API      : activo SIN MariaDB (HTTP 503)"
  else
    err "Backend API      : detenido (puerto ${API_PORT})"
  fi

  if [[ "$web_code" =~ ^(200|304)$ ]]; then
    ok "Frontend (Vite)  : activo (http://localhost:${WEB_PORT})"
  else
    err "Frontend (Vite)  : detenido (puerto ${WEB_PORT})"
  fi

  if [[ "$print_code" == "200" ]]; then
    ok "Impresora/Escán. : activo (/monitor y /escaner en :${PRINT_PORT})"
  else
    err "Impresora/Escán. : detenido (puerto ${PRINT_PORT})"
  fi
  echo ""
}

cmd_status() {
  print_banner
  print_status
}

launch_and_wait() {
  info "Iniciando Backend (PHP), Frontend (Vite) y Print-Agent (.NET)..."
  start_backend
  start_frontend
  start_print_agent

  local ok_all=true
  wait_for_service "Backend API" "http://127.0.0.1:${API_PORT}/api/health" "$BACKEND_PID" "$LOG_DIR/backend.log" 15 true || ok_all=false
  wait_for_service "Frontend (Vite)" "http://localhost:${WEB_PORT}" "$FRONTEND_PID" "$LOG_DIR/frontend.log" 25 || ok_all=false
  wait_for_service "Impresora + Escáner" "http://127.0.0.1:${PRINT_PORT}/api/estado" "$PRINT_PID" "$LOG_DIR/print-agent.log" 60 || ok_all=false

  [[ "$ok_all" == true ]]
}

# ==============================================================================
# Punto de entrada principal
# ==============================================================================
main() {
  parse_args "$@"

  case "$ACTION" in
    stop)
      cmd_stop
      exit 0
      ;;
    status)
      cmd_status
      exit 0
      ;;
  esac

  print_banner
  check_prerequisites
  check_mariadb
  check_ports_free

  trap cleanup EXIT INT TERM

  if ! launch_and_wait; then
    err "Uno o más servicios no pudieron iniciar. Revisa los logs en ${LOG_DIR}."
    exit 1
  fi

  print_dashboard

  if [[ "$AUTO_OPEN" == true ]]; then
    info "Abriendo Mostra, monitor de impresora y escáner en el navegador..."
    open_url "http://localhost:${WEB_PORT}"
    open_url "http://127.0.0.1:${PRINT_PORT}/monitor"
    open_url "http://127.0.0.1:${PRINT_PORT}/escaner"
  fi

  # Bucle de supervisión e interacción
  if [[ -t 0 ]]; then
    local key=""
    while true; do
      check_running_health || true
      if read -r -n 1 -t 2 key 2>/dev/null; then
        case "$key" in
          1)
            info "Abriendo Frontend POS..."
            open_url "http://localhost:${WEB_PORT}"
            ;;
          2)
            info "Abriendo monitor de impresora virtual..."
            open_url "http://127.0.0.1:${PRINT_PORT}/monitor"
            ;;
          3)
            info "Abriendo escáner virtual..."
            open_url "http://127.0.0.1:${PRINT_PORT}/escaner"
            ;;
          t|T)
            send_test_ticket
            ;;
          l|L)
            show_recent_logs
            ;;
          e|E|s|S)
            print_status
            ;;
          r|R)
            restart_all
            ;;
          q|Q)
            break
            ;;
          $'\n'|'')
            ;;
          *)
            ;;
        esac
      fi
    done
  else
    while true; do
      if ! check_running_health; then
        exit 1
      fi
      sleep 2
    done
  fi
}

main "$@"
