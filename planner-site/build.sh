#!/bin/sh
# Vercel build for planner.nusagolf.com: the website at / and the app at /planner/, nothing else from this repository.
set -eu
cd "$(dirname "$0")"
rm -rf dist
mkdir dist
cp -R ../nusa-planner/. dist/
cp -R ../planner dist/planner
rm -rf dist/planner/tests dist/planner/README.md
# this copy names its own address, for Google and for link previews
sed -i 's#https://miygolf.github.io/nusa-planner/#https://planner.nusagolf.com/#g' dist/index.html dist/capture/index.html dist/capture/android/index.html dist/privacy/index.html
