#!/usr/bin/env bash
# Fabrique l'app Android TV à partir de la même interface que la Fire TV.
#   android/build.sh INTERFACE SORTIE.apk [essai]
# INTERFACE est une copie d'IPTVnator avec web/tivi.patch. « essai » permet d'inspecter la page : jamais pour une télé.
# TIVI_CLE est le fichier de la clé de signature. La même clé est nécessaire pour mettre à jour une app installée.
set -euo pipefail
ici="$(cd "$(dirname "$0")" && pwd)"; racine="$(dirname "$ici")"
src="$(cd "$1" && pwd)"; sortie="$2"; essai="${3:-}"
: "${TIVI_CLE:?Indiquez la clé de signature dans TIVI_CLE}"
sdk="${ANDROID_HOME:-$HOME/Library/Android/sdk}"; bt="$sdk/build-tools/35.0.0"; jar="$sdk/platforms/android-34/android.jar"
b="$racine/build/android"; rm -rf "$b"; mkdir -p "$b"/{gen,classes,res,assets}
node "$racine/outils/page-tele.mjs" "$src" "$b/assets/passerelle.html"
if [ -z "${SANS_VITE:-}" ]; then
  (cd "$src" && TIVI_MANIFEST="$racine/manifest.toml" npx vite build --config apps/tv/vite.config.ts)
fi
cp -R "$src/dist/apps/tv/." "$b/assets/"; rm -f "$b/assets/appinfo.json"
cp "$racine/web/remux/remux.js" "$b/assets/"
cp -R "$racine/web/licences" "$racine/web/LICENSE-IPTVnator.md" "$racine/web/THIRD-PARTY.md" "$b/assets/"
# Le même texte pour toutes les télés, et une largeur fixe de 1920 points.
node - "$b/assets" <<'JS'
const fs = require('fs'), d = process.argv[2];
const app = fs.readdirSync(d + '/assets').filter(n => /^index-.*\.js$/.test(n));
if (app.length !== 1) throw new Error('Une seule interface est attendue');
const f = `${d}/assets/${app[0]}`;
let t = fs.readFileSync(f, 'utf8');
for (const [de, vers] of [[/this Fire TV\b/g, 'this TV'], [/cette Fire TV\b/g, 'cette télé'], [/\bla Fire TV\b/g, 'la télé'], [/([`'"])Fire TV\1/g, '$1Google TV$1']]) {
  if (!de.test(t)) throw new Error(`Texte introuvable : ${de}`);
  t = t.replace(de, vers);
}
if (!t.includes('TiviAndroid')) throw new Error("L'interface ne connaît pas l'app Android");
fs.writeFileSync(f, t);
const p = d + '/index.html', page = fs.readFileSync(p, 'utf8');
const large = page.replace('width=device-width,initial-scale=1', 'width=1920,user-scalable=no');
if (large === page) throw new Error('Largeur de page introuvable');
fs.writeFileSync(p, large);
JS
node "$ici/images.mjs" "$b/res"
manifeste="$ici/AndroidManifest.xml"
if [ "$essai" = essai ]; then
  sed 's/android:allowBackup="false"/& android:debuggable="true"/' "$manifeste" >"$b/AndroidManifest.xml"; manifeste="$b/AndroidManifest.xml"
fi
"$bt/aapt2" compile --dir "$b/res" -o "$b/res.zip"
"$bt/aapt2" link -o "$b/nu.apk" -I "$jar" --manifest "$manifeste" --java "$b/gen" -A "$b/assets" "$b/res.zip"
javac -Xlint:-options -encoding UTF-8 --release 8 -cp "$jar" -d "$b/classes" "$b/gen/io/tivi/androidtv/R.java" "$ici"/src/io/tivi/androidtv/*.java
"$bt/d8" --release --min-api 26 --lib "$jar" --output "$b" "$b"/classes/io/tivi/androidtv/*.class
(cd "$b" && zip -qj nu.apk classes.dex)
"$bt/zipalign" -f -p 4 "$b/nu.apk" "$b/aligne.apk"
"$bt/apksigner" sign --ks "$TIVI_CLE" --ks-pass "pass:${TIVI_CLE_PASSE:-android}" --out "$sortie" "$b/aligne.apk"
"$bt/apksigner" verify "$sortie"
"$bt/aapt2" dump badging "$sortie" | grep -E "^package|banner|debuggable" | cut -c1-200
