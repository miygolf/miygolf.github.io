#!/bin/sh
# Cloudflare Pages build for planner.nusagolf.com: the website at / and the app at /planner/, nothing else from this repository.
set -eu
cd "$(dirname "$0")"
rm -rf dist
mkdir dist
cp -R ../nusa-planner/. dist/
cp -R ../planner dist/planner
rm -rf dist/planner/tests dist/planner/README.md
# Short address for the app: planner.nusagolf.com/app
printf '%s\n' '/app /planner/ 302' '/app/ /planner/ 302' > dist/_redirects
