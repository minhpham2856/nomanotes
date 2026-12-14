#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf dist && mkdir -p dist/nomanotes dist/Nomanotes
cp manifest.json main.js styles.css dist/nomanotes/
cp theme/manifest.json theme/theme.css dist/Nomanotes/
(cd dist && zip -qr nomanotes.zip nomanotes && zip -qr nomanotes-theme.zip Nomanotes)
