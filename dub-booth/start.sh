#!/bin/sh
# DUB BOOTH - local server for Mac / Linux.
# Serves this folder on http://localhost:8765/ and opens it in your browser.
# YouTube & TikTok clips need this (their players refuse pages opened straight from a file);
# the cartoon reels and your own video files also work by just opening index.html.
# Only this computer can reach the server (it listens on 127.0.0.1). Press Ctrl+C to stop it.

PORT=8765
URL="http://localhost:$PORT/"

cd "$(dirname "$0")" || exit 1

PY=""
for c in python3 python; do
  if command -v "$c" >/dev/null 2>&1 && "$c" -c 'import sys; sys.exit(0 if sys.version_info[0] >= 3 else 1)' >/dev/null 2>&1; then
    PY="$c"
    break
  fi
done
if [ -z "$PY" ]; then
  echo "DUB BOOTH needs Python 3 to run its little local server."
  echo "Install it from https://www.python.org/downloads/ (or your package manager) and run ./start.sh again."
  exit 1
fi

port_open() {
  "$PY" -c 'import socket, sys
s = socket.socket(); s.settimeout(0.3)
sys.exit(0 if s.connect_ex(("127.0.0.1", int(sys.argv[1]))) == 0 else 1)' "$PORT" >/dev/null 2>&1
}

open_url() {
  if [ "$(uname -s 2>/dev/null)" = "Darwin" ] && command -v open >/dev/null 2>&1; then
    open "$URL" >/dev/null 2>&1 && return 0
  fi
  if command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$URL" >/dev/null 2>&1 && return 0
  fi
  echo "Open $URL in your browser."
}

if port_open; then
  echo "Port $PORT is already in use."
  echo "If DUB BOOTH is already running, just open $URL"
  echo "Otherwise close the program using port $PORT and run ./start.sh again."
  exit 1
fi

echo ""
echo "  DUB BOOTH is starting at $URL"
echo "  (your browser opens by itself in a moment; keep this window open while you play, Ctrl+C stops it)"
echo ""

# open the browser once the server is listening (wait up to 15 s)
(
  i=0
  while [ $i -lt 60 ]; do
    if port_open; then open_url; exit 0; fi
    sleep 0.25 2>/dev/null || sleep 1
    i=$((i + 1))
  done
  echo "The server did not start; see the messages above."
) &

exec "$PY" -m http.server "$PORT" --bind 127.0.0.1
