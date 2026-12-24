#!/usr/bin/env bash
# Prépare dans build/publication/ les fichiers d'une version GitHub, ceux que install.sh télécharge.
# À lancer après « npm run build:release ».
set -euo pipefail
cd "$(dirname "$0")/.."
sortie=build/publication
rm -rf "$sortie"
mkdir -p "$sortie"
cp build/armv7-release/tivi_armv7.vpkg build/aarch64-release/tivi_aarch64.vpkg "$sortie/"
COPYFILE_DISABLE=1 tar -czf "$sortie/passerelle.tar.gz" --exclude test.mjs passerelle
(cd "$sortie" && shasum -a 256 tivi_* passerelle.tar.gz >SHA256SUMS)
ls -l "$sortie"
