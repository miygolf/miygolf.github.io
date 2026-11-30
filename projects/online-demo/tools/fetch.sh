#!/usr/bin/env bash
# Drive folder 1o7Pfe1ATr_-kj6hpaih33WyXYksU30DT (30 Nov 2026, demo for the online class) -> .src/ (footage, not committed)
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .src/IMG_0543.MOV ] || curl -sSL -o .src/IMG_0543.MOV "https://drive.usercontent.google.com/download?id=1To8IeWVxewJxl_yBaGBGnw7ZRaDsYKzu&export=download&confirm=t"
ls -la .src
