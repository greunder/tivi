#!/usr/bin/env bash
# Compile dans build/boutique/ les paquets de l'Appstore d'Amazon.
# Même app que sur GitHub, avec l'identifiant de la boutique : les deux versions sont deux apps différentes sur la télé.
set -euo pipefail
cd "$(dirname "$0")/.."
github=com.example.tivi
boutique=io.github.greunder.tivi
sortie="$PWD/build/boutique"
copie="$(mktemp -d)"
trap 'rm -rf "$copie"' EXIT
rsync -a --exclude /build --exclude .git ./ "$copie/"
sed -i.bak "s/${github//./\\.}/$boutique/g" "$copie/manifest.toml" "$copie/app.json" "$copie"/assets/assets/*.js
find "$copie" -maxdepth 3 -name '*.bak' -not -path '*/node_modules/*' -delete
(cd "$copie" && npm run build:release)
mkdir -p "$sortie"
cp "$copie/build/armv7-release/tivi_armv7.vpkg" "$copie/build/aarch64-release/tivi_aarch64.vpkg" "$sortie/"
ls -l "$sortie"
