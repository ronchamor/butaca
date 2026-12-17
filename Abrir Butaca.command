#!/bin/bash
# Doble clic para abrir Butaca en http://localhost:8080
cd "$(dirname "$0")" || exit 1
PORT=8080

if ! command -v python3 >/dev/null 2>&1; then
  echo "Necesitás Python 3. Ejecutá:  xcode-select --install"
  read -r -p "Presioná Enter para cerrar…"
  exit 1
fi

if lsof -i :$PORT >/dev/null 2>&1; then
  echo "Butaca ya está corriendo. Abriendo el navegador…"
else
  echo "Iniciando Butaca en http://localhost:$PORT  (cerrá esta ventana para apagarlo)"
  python3 -m http.server $PORT --bind 127.0.0.1 >/dev/null 2>&1 &
  SERVER_PID=$!
  trap 'kill $SERVER_PID 2>/dev/null' EXIT
  sleep 1
fi

if [ -d "/Applications/Google Chrome.app" ]; then
  open -a "Google Chrome" "http://localhost:$PORT"
else
  open "http://localhost:$PORT"
fi

[ -n "$SERVER_PID" ] && wait $SERVER_PID
