#!/usr/bin/env bash
# Pembuka Studio sekarang menuju editor E-LOTO Lab.
set -euo pipefail
cd "$(dirname "$0")"
exec ./buka-lab.sh "$@"
