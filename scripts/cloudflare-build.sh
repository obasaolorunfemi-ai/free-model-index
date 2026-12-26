#!/bin/sh
# Lays the page out the way Cloudflare serves it: under /models, with the header and redirect rules at the top.
# Usage: scripts/cloudflare-build.sh <data directory>
set -eu
rm -rf dist
node src/site.mjs --data "$1" --out dist/models
cp hosting/_headers hosting/_redirects dist/
