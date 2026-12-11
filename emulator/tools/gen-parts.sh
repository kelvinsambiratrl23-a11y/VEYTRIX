#!/usr/bin/env bash
# Membuat parts/wokwi-parts.json dari @wokwi/elements (MIT) memakai Chrome headless.
set -euo pipefail
cd "$(dirname "$0")/.."
PORT=${GEN_PORT:-8937}
python3 -m http.server "$PORT" --bind 127.0.0.1 >/dev/null 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
sleep 0.7
PROFILE=$(mktemp -d)
google-chrome --headless=new --disable-gpu --user-data-dir="$PROFILE" --window-size=1600,1600 \
  --virtual-time-budget=20000 --dump-dom "http://127.0.0.1:$PORT/tools/gen-wokwi-parts.html" 2>/dev/null \
  | python3 -c 'import sys,html,re,json; m=re.search(r"<pre id=\"out\">(.*?)</pre>", sys.stdin.read(), re.S); d=json.loads(html.unescape(m.group(1))); json.dump(d, open("parts/wokwi-parts.json","w"), ensure_ascii=False); print(len(d), "komponen;", sum(1 for x in d if x.get("error")), "gagal")'
rm -rf "$PROFILE"
