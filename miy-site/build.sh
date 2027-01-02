#!/bin/sh
# Cloudflare Pages build for miy.nusagolf.com: the MIY Golf website at /, /package/ and the students' pages at /student/, nothing else from this repository.
# The apps (portal, practice, claim) stay at miygolf.github.io, because a phone keeps their data under the address it was saved at.
set -eu
cd "$(dirname "$0")"
rm -rf dist
mkdir -p dist/portal/icons dist/portal/fonts
cp ../index.html ../icon.png ../logo.jpg ../share.jpg 404.html robots.txt sitemap.xml _headers dist/
cp -R ../package ../student ../fonts ../img dist/
# what the student page borrows from the portal: icons, the DuitNow QR and the font
cp ../portal/icons/icon-192.png ../portal/icons/apple-touch-icon.png ../portal/icons/duitnow-qr.png dist/portal/icons/
cp ../portal/fonts/geist.woff2 dist/portal/fonts/
# someone who types the address of an app here is taken to where it lives
for a in portal practice claim academy; do printf '/%s https://miygolf.github.io/%s/ 302\n/%s/ https://miygolf.github.io/%s/ 302\n' $a $a $a $a; done > dist/_redirects
