#!/usr/bin/env bash
# Prépare dans build/publication/ les fichiers d'une version GitHub, ceux que install.sh télécharge.
# À lancer après « npm run build:release ».
set -euo pipefail
cd "$(dirname "$0")/.."
sortie=build/publication
version="$(sed -n 's/^version = "\(.*\)"/\1/p' manifest.toml)"
grep -q "VERSION = '$version'" passerelle/update.mjs || {
  echo "La version de passerelle/update.mjs n'est pas $version." >&2
  exit 1
}
build="$(sed -n 's/^build-number = \([0-9]*\).*/\1/p' manifest.toml)"
grep -q "BUILD = $build;" passerelle/update.mjs || {
  echo "Le build de passerelle/update.mjs n'est pas $build." >&2
  exit 1
}
id="$(sed -n 's/^id = "\(.*tivi\)"/\1/p' manifest.toml)"
grep -qx "APP=$id.main" install.sh && grep -q "\"$id.main\"" app.json || {
  echo "L'identifiant $id n'est pas le même dans manifest.toml, app.json et install.sh." >&2
  exit 1
}
rm -rf "$sortie"
mkdir -p "$sortie"
cp build/armv7-release/tivi_armv7.vpkg build/aarch64-release/tivi_aarch64.vpkg "$sortie/"
COPYFILE_DISABLE=1 tar --no-xattrs -czf "$sortie/passerelle.tar.gz" --no-mac-metadata --exclude '*test.mjs' --exclude '._*' passerelle
# Refait à chaque fois : un ancien PDF garderait une ancienne commande.
python3 outils/installation/guide.py "$sortie/Guide-installation.pdf"
outils/installation/paquet.sh "$sortie/Installer-Tivi.zip" "$sortie" "$sortie/Guide-installation.pdf"
(cd "$sortie" && shasum -a 256 tivi_* passerelle.tar.gz Installer-Tivi.zip Guide-installation.pdf >SHA256SUMS)
ls -l "$sortie"
