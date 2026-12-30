#!/usr/bin/env bash
# Met l'assistant dans un .zip : un double-clic l'ouvre, et le fichier reste exécutable.
#   paquet.sh SORTIE.zip                                  l'assistant télécharge la dernière version publiée
#   paquet.sh SORTIE.zip DOSSIER [GUIDE.pdf]              il installe les paquets de ce dossier, sans rien télécharger
set -euo pipefail
ici="$(cd "$(dirname "$0")" && pwd)"
sortie="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
dossier="$tmp/Installer Tivi"
mkdir -p "$dossier/fichiers"
cp "$ici/Installer Tivi.command" "$dossier/"
cp "$ici/../../install.sh" "$dossier/fichiers/"
chmod 755 "$dossier/Installer Tivi.command"
if [ -n "${2:-}" ]; then
  for fichier in tivi_armv7.vpkg tivi_aarch64.vpkg passerelle.tar.gz; do cp "$2/$fichier" "$dossier/fichiers/"; done
  (cd "$dossier/fichiers" && shasum -a 256 tivi_* passerelle.tar.gz >SHA256SUMS)
fi
[ -z "${3:-}" ] || cp "$3" "$dossier/"
rm -f "$sortie"
(cd "$tmp" && COPYFILE_DISABLE=1 zip -qrX "$sortie" "Installer Tivi")
