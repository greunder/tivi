#!/usr/bin/env bash
# Installe tivi sur une Fire TV Vega OS, du premier démarrage à l'ouverture de l'app.
#
#   curl -fsSL https://raw.githubusercontent.com/greunder/tivi/main/install.sh | bash
#
# Options (avec curl : « | bash -s -- --tv 192.168.1.20 ») :
#   --tv ADRESSE       adresse IP de la Fire TV (sinon elle est cherchée sur le réseau)
#   --paquet FICHIER   installer ce .vpkg au lieu de la dernière version publiée
#   --compiler         compiler l'app depuis ce dossier avant de l'installer
#   --sans-passerelle  ne pas installer la passerelle web sur l'ordinateur
#   --sans-ouvrir      installer sans ouvrir l'app ni la passerelle
#   --aide             afficher cette aide
#
# Rien n'est envoyé ailleurs que chez Amazon (activation du mode développeur, outils Vega).
set -uo pipefail

APP=com.example.tivi.main
DEPOT="${TIVI_DEPOT:-https://github.com/greunder/tivi/releases/latest/download}"
OUTILS_AMAZON=https://sdk-installer.vega.labcollab.net/get_vvm.sh
CHEZ_MOI="$HOME/tivi"

etape() { printf '\n\033[1;35m▸ %s\033[0m\n' "$*"; }
ok() { printf '  \033[32m✓\033[0m %s\n' "$*"; }
info() { printf '  %s\n' "$*"; }
erreur() {
  printf '\n\033[31m✗ %s\033[0m\n' "$1" >&2
  shift
  [ $# -eq 0 ] || printf '  %s\n' "$@" >&2
  exit 1
}

# Les réponses viennent du clavier : l'entrée standard peut être le script lui-même.
a_un_clavier() { [ -z "${TIVI_SANS_QUESTION:-}" ] && { : </dev/tty; } 2>/dev/null; }
demander() {
  local reponse=''
  a_un_clavier || erreur "Une réponse est nécessaire : lancez la commande dans un terminal."
  printf '  %s ' "$1" >/dev/tty
  read -r reponse </dev/tty || true
  printf '%s' "$reponse"
}
accepter() {
  case "$(demander "$1 [O/n]")" in [nN]*) return 1 ;; *) return 0 ;; esac
}

aide() {
  cat <<'AIDE'
Installe tivi sur une Fire TV Vega OS.

  --tv ADRESSE       adresse IP de la Fire TV (sinon elle est cherchée sur le réseau)
  --paquet FICHIER   installer ce .vpkg au lieu de la dernière version publiée
  --compiler         compiler l'app depuis ce dossier avant de l'installer
  --sans-passerelle  ne pas installer la passerelle web sur l'ordinateur
  --sans-ouvrir      installer sans ouvrir l'app ni la passerelle
  --aide             afficher cette aide
AIDE
}

outils() {
  etape "1/5  Outils sur cet ordinateur"
  case "$(uname -s)" in
    Darwin | Linux) ;;
    *) erreur "Les outils d'Amazon n'existent que pour macOS et Linux." ;;
  esac
  local majeure
  # Lancé par la passerelle : personne ne peut répondre, donc rien de nouveau n'est installé.
  if ! a_un_clavier && ! PATH="$HOME/vega/bin:$PATH" command -v vega >/dev/null; then
    erreur "Les outils Vega d'Amazon manquent sur cet ordinateur." "Lancez une fois l'installation dans un terminal."
  fi
  majeure="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null </dev/null || echo 0)"
  if [ "$majeure" -lt 20 ]; then
    if command -v brew >/dev/null && accepter "Node.js 20 ou plus est nécessaire. L'installer avec Homebrew ?"; then
      brew install node </dev/null || erreur "Homebrew n'a pas pu installer Node.js."
    else
      erreur "Node.js 20 ou plus est nécessaire." "Installez-le depuis https://nodejs.org puis relancez la commande."
    fi
  fi
  ok "Node.js $(node --version </dev/null)"

  export PATH="$HOME/vega/bin:$PATH"
  if ! command -v vega >/dev/null; then
    info "Les outils Vega d'Amazon manquent. Le téléchargement est gros et peut être long."
    accepter "Les installer maintenant ($OUTILS_AMAZON) ?" || erreur "Installation arrêtée."
    curl -fsSL "$OUTILS_AMAZON" -o "$TMP/get_vvm.sh" || erreur "Téléchargement impossible : vérifiez votre connexion."
    bash "$TMP/get_vvm.sh" </dev/tty || erreur "L'installateur d'Amazon a échoué. Son message est juste au-dessus."
    hash -r
    command -v vega >/dev/null || erreur "Outils Vega introuvables." "Ouvrez un nouveau terminal et relancez la commande."
  fi
  if ! vda version >/dev/null 2>&1; then
    info "Installation du SDK Vega…"
    vega sdk install </dev/null || erreur "Le SDK Vega n'a pas pu être installé."
  fi
  ok "Outils Vega prêts"
}

vda() { vega exec vda "$@" </dev/null; }

# Adresses du réseau local qui répondent sur le port 5555.
chercher() {
  node - <<'JS'
const net = require('node:net');
const own = Object.values(require('node:os').networkInterfaces())
  .flat()
  .filter((a) => a.family === 'IPv4' && !a.internal)
  .filter((a) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address))
  .map((a) => a.address);
const all = [...new Set(own.map((a) => a.replace(/\.\d+$/, '')))]
  .flatMap((n) => Array.from({length: 254}, (_, i) => `${n}.${i + 1}`))
  .filter((a) => !own.includes(a));
const answers = (host) =>
  new Promise((resolve) => {
    const socket = net.connect({host, port: 5555});
    const end = (found) => {
      socket.destroy();
      resolve(found);
    };
    socket.setTimeout(1200, () => end(false));
    socket.on('connect', () => end(true)).on('error', () => end(false));
  });
(async () => {
  const worker = async () => {
    for (let host; (host = all.shift()); ) {
      if (await answers(host)) console.log(host);
    }
  };
  await Promise.all(Array.from({length: 64}, worker));
})();
JS
}

# Affiche l'architecture si l'adresse est bien une Fire TV sous Vega OS.
architecture() {
  vda connect "$1:5555" >/dev/null 2>&1
  vega device info --device "$1:5555" 2>/dev/null </dev/null | node -e '
    let text = "";
    process.stdin.on("data", (d) => (text += d)).on("end", () => {
      try {
        const info = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
        if (info.os === "vega") console.log(info.architecture);
      } catch {}
    });'
}

# Remplit TV et ARCH ; échoue si aucune Fire TV n'est prête.
trouver() {
  local adresse arch trouvees=() archs=() choix i
  for adresse in $(if [ -n "$1" ]; then echo "$1"; else chercher; fi); do
    arch="$(architecture "$adresse")"
    [ -n "$arch" ] || continue
    trouvees+=("$adresse")
    archs+=("$arch")
  done
  [ ${#trouvees[@]} -gt 0 ] || return 1
  choix=1
  if [ ${#trouvees[@]} -gt 1 ]; then
    info "Plusieurs Fire TV sont prêtes :"
    for i in "${!trouvees[@]}"; do info "  $((i + 1)). ${trouvees[$i]}"; done
    choix="$(demander "Laquelle ? (1 à ${#trouvees[@]})")"
    case "$choix" in '' | *[!0-9]*) erreur "Réponse non comprise." ;; esac
    [ "$choix" -ge 1 ] && [ "$choix" -le ${#trouvees[@]} ] || erreur "Réponse non comprise."
  fi
  TV="${trouvees[$((choix - 1))]}"
  ARCH="${archs[$((choix - 1))]}"
}

premiere_fois() {
  local code essai
  a_un_clavier || erreur "Aucune Fire TV prête n'a été trouvée."
  info "Aucune Fire TV prête n'a été trouvée. Faisons-le ensemble, une seule fois."
  info ""
  info "Sur la télé :"
  info "  1. Settings (Paramètres) > My Fire TV > About"
  info "  2. Appuyez 7 fois sur OK sur le nom de l'appareil, puis Retour"
  info "  3. Developer options > Developer Mode > Continue : un code de 6 caractères s'affiche"
  info ""
  code="$(demander "Tapez ce code (ou juste Entrée si Developer Mode est déjà « Enabled ») :")"
  code="$(printf '%s' "$code" | tr -d ' ')"
  if [ -n "$code" ]; then
    info "Votre navigateur va s'ouvrir : connectez-vous à votre compte développeur Amazon (gratuit) et choisissez Allow."
    vega devmode login </dev/tty || erreur "La connexion à Amazon a échoué." "Compte gratuit : https://developer.amazon.com"
    vega devmode enable-device --code "$code" </dev/tty || erreur "Amazon a refusé ce code." "Il expire vite : affichez-en un nouveau sur la télé et relancez la commande."
    ok "Mode développeur activé. La Fire TV redémarre."
  fi
  info ""
  info "Encore sur la télé, après son redémarrage :"
  info "  4. My Fire TV > Developer options > Connection Mode > TCP/IP"
  info "  5. Use standard port 5555 > Continue (la Fire TV redémarre une dernière fois)"
  info ""
  demander "Appuyez sur Entrée quand c'est fait :" >/dev/null
  info "Recherche de la Fire TV (3 minutes au plus)…"
  essai=$((SECONDS + 180))
  while [ $SECONDS -lt $essai ]; do
    trouver "$1" && return 0
    sleep 5
  done
  erreur "Fire TV toujours introuvable." \
    "Vérifiez qu'elle est sur le même réseau que cet ordinateur (pas un Wi-Fi invité)." \
    "Son adresse est dans Settings > My Fire TV > About > Network ; essayez ensuite : --tv ADRESSE"
}

somme() {
  if command -v shasum >/dev/null; then shasum -a 256 "$1"; else sha256sum "$1"; fi | cut -d' ' -f1
}
# Télécharge un fichier publié et vérifie son empreinte.
telecharger() {
  local attendue
  curl -fsSL --retry 2 "$DEPOT/$1" -o "$TMP/$1" 2>/dev/null || return 1
  [ -s "$TMP/SHA256SUMS" ] || curl -fsSL --retry 2 "$DEPOT/SHA256SUMS" -o "$TMP/SHA256SUMS" 2>/dev/null || return 1
  attendue="$(awk -v f="$1" '$2 == f {print $1}' "$TMP/SHA256SUMS")"
  [ -n "$attendue" ] && [ "$(somme "$TMP/$1")" = "$attendue" ] ||
    erreur "Le fichier $1 est abîmé ou incomplet." "Relancez la commande."
}

compiler() {
  [ -n "$ICI" ] || erreur "--compiler demande une copie complète du projet."
  info "Compilation (quelques minutes)…"
  (cd "$ICI" && { [ -d node_modules ] || npm ci --no-audit --no-fund; } && npm run build:release) \
    </dev/null >"$TMP/compilation.log" 2>&1 || {
    tail -20 "$TMP/compilation.log" >&2
    erreur "La compilation a échoué."
  }
}

paquet() {
  local cible local_
  etape "3/5  Application"
  case "$ARCH" in
    armv7*) cible=armv7 ;;
    aarch64 | arm64) cible=aarch64 ;;
    *) erreur "Modèle de Fire TV inconnu ($ARCH)." ;;
  esac
  local_="$ICI/build/$cible-release/tivi_$cible.vpkg"
  if [ -n "$PAQUET" ]; then
    [ -s "$PAQUET" ] || erreur "Fichier introuvable : $PAQUET"
  elif [ -n "$COMPILER" ]; then
    compiler
    PAQUET="$local_"
  elif telecharger "tivi_$cible.vpkg"; then
    PAQUET="$TMP/tivi_$cible.vpkg"
  elif [ -n "$ICI" ]; then
    info "Aucune version publiée n'est accessible : l'app sera compilée ici."
    compiler
    PAQUET="$local_"
  else
    erreur "Aucune version publiée n'est accessible." "Vérifiez votre connexion, ou regardez https://github.com/greunder/tivi/releases"
  fi
  [ -s "$PAQUET" ] || erreur "Le paquet n'a pas été produit : $PAQUET"
  ok "Paquet prêt ($cible)"
}

# Compare « version build » du paquet et de l'app déjà sur la télé : plus, pareil, moins,
# ou rien si l'un des deux n'a pas pu être lu.
comparer() {
  node -e '
    const [paquet, tele] = process.argv.slice(1);
    const nouveau = /\bv(\d+)\.(\d+)\.(\d+) b(\d+)\b/.exec(paquet);
    const version = /^\s*version:\s*(\d+)\.(\d+)\.(\d+)\s*$/m.exec(tele);
    const build = /^\s*build number:\s*(\d+)\s*$/m.exec(tele);
    if (nouveau && version && build) {
      const la = [...version.slice(1), build[1]];
      const ecart = nouveau.slice(1).map((n, i) => n - la[i]).find((n) => n) || 0;
      console.log(ecart > 0 ? "plus" : ecart < 0 ? "moins" : "pareil");
    }' "$(vega exec vpt info "$PAQUET" 2>/dev/null </dev/null)" \
    "$(vda -s "$TV:5555" shell "vpm info ${APP%.main}" 2>/dev/null | tr -d '\r')"
}

installer() {
  local sortie
  etape "4/5  Installation sur la Fire TV"
  # Toujours par-dessus, jamais de désinstallation : elle effacerait playlists, reprises et historique.
  case "$(comparer)" in
    moins) erreur "La Fire TV a déjà une version plus récente de tivi : rien n'a été changé." \
      "Ne la désinstallez pas pour en mettre une plus ancienne : vos playlists et votre historique seraient effacés." ;;
    pareil)
      ok "Cette version est déjà installée : rien à changer"
      [ -n "$SANS_OUVRIR" ] || vega device launch-app --device "$TV:5555" --appName "$APP" >/dev/null 2>&1 </dev/null
      return
      ;;
  esac
  vega device terminate-app --device "$TV:5555" --appName "$APP" >/dev/null 2>&1 </dev/null
  sortie="$(vega device install-app --device "$TV:5555" --packagePath "$PAQUET" 2>&1 </dev/null)"
  vega device installed-apps --device "$TV:5555" 2>/dev/null </dev/null | grep -qF "$APP" &&
    ! printf '%s' "$sortie" | grep -qiE 'fail|error' ||
    erreur "La Fire TV a refusé l'installation :" "$sortie"
  ok "tivi est installé"
  [ -n "$SANS_OUVRIR" ] && return
  vega device launch-app --device "$TV:5555" --appName "$APP" >/dev/null 2>&1 </dev/null &&
    ok "tivi s'ouvre sur la télé"
}

passerelle() {
  local dossier
  etape "5/5  Passerelle web"
  if [ -n "$SANS_PASSERELLE" ]; then
    info "Ignorée, comme demandé."
    return
  fi
  if [ -n "$ICI" ]; then
    dossier="$ICI/passerelle"
  elif telecharger passerelle.tar.gz; then
    dossier="$CHEZ_MOI/passerelle"
    mkdir -p "$CHEZ_MOI" && tar -xzf "$TMP/passerelle.tar.gz" -C "$CHEZ_MOI" ||
      erreur "La passerelle n'a pas pu être copiée dans $CHEZ_MOI."
  else
    info "Non disponible pour l'instant : l'app marche sans elle."
    return
  fi
  ok "Passerelle dans $dossier"
  if curl -fs -m 2 http://127.0.0.1:4780/tv/hello >/dev/null; then
    ok "Elle est déjà ouverte"
  elif [ -z "$SANS_OUVRIR" ] && [ "$(uname -s)" = Darwin ]; then
    open "$dossier/Passerelle tivi.command" && ok "Elle s'ouvre dans votre navigateur"
  else
    info "Pour l'ouvrir : node \"$dossier/server.mjs\""
  fi
}

main() {
  local adresse=''
  PAQUET='' COMPILER='' SANS_PASSERELLE='' SANS_OUVRIR='' TV='' ARCH='' ICI=''
  while [ $# -gt 0 ]; do
    case "$1" in
      --tv | --paquet)
        [ -n "${2:-}" ] || erreur "$1 attend une valeur."
        if [ "$1" = --tv ]; then adresse="${2%:5555}"; else PAQUET="$2"; fi
        shift
        ;;
      --compiler) COMPILER=1 ;;
      --sans-passerelle) SANS_PASSERELLE=1 ;;
      --sans-ouvrir) SANS_OUVRIR=1 ;;
      --aide | -h | --help) aide; return ;;
      *) erreur "Option inconnue : $1" "Voir --aide." ;;
    esac
    shift
  done
  if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "$(dirname "${BASH_SOURCE[0]}")/manifest.toml" ]; then
    ICI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  fi
  TMP="$(mktemp -d)"
  trap 'rm -rf "$TMP"' EXIT

  outils
  etape "2/5  Recherche de la Fire TV"
  trouver "$adresse" || premiere_fois "$adresse"
  ok "Fire TV trouvée : $TV"
  paquet
  installer
  passerelle

  etape "Terminé"
  info "Sur la télé : ajoutez votre playlist, ou Réglages > Passerelle web > Associer la passerelle web."
  info "Mode d'emploi : https://github.com/greunder/tivi/blob/main/docs/UTILISATION.md"
}

# Tout est lu avant d'être lancé : un téléchargement coupé n'exécute rien.
main "$@"
