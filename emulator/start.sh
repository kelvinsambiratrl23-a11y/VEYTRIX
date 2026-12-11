#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
LAB_PYTHON="${ELOTO_PYTHON:-python3}"
if [ -z "${ELOTO_PYTHON:-}" ] && [ -x .venv/bin/python ]; then LAB_PYTHON="$PWD/.venv/bin/python"; fi
if ! "$LAB_PYTHON" -c 'import aiohttp, PIL' 2>/dev/null; then
  python3 -m venv .venv
  .venv/bin/pip install -r requirements.txt
  LAB_PYTHON="$PWD/.venv/bin/python"
fi
"$LAB_PYTHON" install_runtime.py
if [ ! -f node_modules/monaco-editor/min/vs/loader.js ]; then
  npm ci --ignore-scripts --no-audit --no-fund
fi
mkdir -p build
if [ ! -f build/models.so ] || [ models.c -nt build/models.so ] || [ ../sim/chips/src/ili9488.c -nt build/models.so ]; then
  gcc -shared -fPIC -O2 -std=c11 -w models.c -o build/models.so
fi
exec "$LAB_PYTHON" server.py
