#!/usr/bin/env bash
# Rebuilds assets/ from the TV app of IPTVnator plus the changes in tivi.patch.
#   web/build.sh             download, patch and build
#   web/build.sh <checkout>  build an existing, already patched checkout
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
commit="$(cat "$root/web/UPSTREAM")"
if [ $# -gt 0 ]; then
  src="$(cd "$1" && pwd)"
else
  src="$root/.tmp/web"
  rm -rf "$src"
  git init -q "$src"
  git -C "$src" fetch -q --depth 1 https://github.com/4gray/iptvnator.git "$commit"
  git -C "$src" checkout -q FETCH_HEAD
  git -C "$src" apply "$root/web/tivi.patch"
  (cd "$src" && ELECTRON_SKIP_BINARY_DOWNLOAD=1 npx -y pnpm@10.33.0 install --frozen-lockfile --ignore-scripts)
fi
(cd "$src" && npx vite build --config apps/tv/vite.config.ts)
rm -rf "$root/assets"
mkdir -p "$root/assets"
cp -R "$src/dist/apps/tv/." "$root/assets/"
(cd "$root/web/remux" && { [ -d node_modules ] || npm ci --no-audit --no-fund; } && npm run -s build)
cp "$root/web/remux/remux.js" "$root/assets/remux.js"
mkdir -p "$root/assets/image"
cp "$root/web/icon.png" "$root/assets/image/icon.png"
rm -f "$root/assets/appinfo.json"
cp "$root/web/LICENSE-IPTVnator.md" "$root/assets/LICENSE-IPTVnator.md"
cp "$root/web/THIRD-PARTY.md" "$root/assets/THIRD-PARTY.md"
