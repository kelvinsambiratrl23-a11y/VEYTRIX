#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

case "${1:-}" in
  --foreground) exec ./emulator/start.sh ;;
  ""|--no-open) ;;
  *) echo "Pemakaian: $0 [--no-open|--foreground]" >&2; exit 2 ;;
esac

LAB_URL="http://127.0.0.1:${ELOTO_LAB_PORT:-8801}"
LAB_LOG="${XDG_RUNTIME_DIR:-/tmp}/eloto-lab.log"
lab_ready() { curl -fsS -o /dev/null --max-time 1 "$LAB_URL/api/workspace"; }

if ! lab_ready 2>/dev/null; then
  setsid nohup "$PWD/emulator/start.sh" >"$LAB_LOG" 2>&1 < /dev/null &
  for ((attempt=0; attempt<180; attempt++)); do
    if lab_ready 2>/dev/null; then break; fi
    sleep 0.25
  done
  if ! lab_ready 2>/dev/null; then
    echo "E-LOTO Lab belum siap. Periksa log: $LAB_LOG" >&2
    exit 1
  fi
fi

echo "E-LOTO Lab: $LAB_URL"
if [ "${1:-}" != "--no-open" ]; then
  xdg-open "$LAB_URL" >/dev/null 2>&1 &
fi
