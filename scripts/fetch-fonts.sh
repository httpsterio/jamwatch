#!/usr/bin/env bash
# Download Baloo 2 and Figtree (SIL OFL 1.1) from google/fonts and build the static
# instances node-canvas needs. fontTools is installed into a throwaway venv.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=assets/fonts
BASE=https://raw.githubusercontent.com/google/fonts/main/ofl
mkdir -p "$OUT/variable"

curl -fsSL -o "$OUT/variable/Baloo2[wght].ttf"  "$BASE/baloo2/Baloo2%5Bwght%5D.ttf"
curl -fsSL -o "$OUT/Baloo2-OFL.txt"             "$BASE/baloo2/OFL.txt"
curl -fsSL -o "$OUT/variable/Figtree[wght].ttf" "$BASE/figtree/Figtree%5Bwght%5D.ttf"
curl -fsSL -o "$OUT/Figtree-OFL.txt"            "$BASE/figtree/OFL.txt"

VENV=$(mktemp -d)
trap 'rm -rf "$VENV"' EXIT
python3 -m venv "$VENV"
"$VENV/bin/pip" install --quiet fonttools
"$VENV/bin/python" scripts/build-fonts.py "$OUT"
ls -l "$OUT" "$OUT/variable"
