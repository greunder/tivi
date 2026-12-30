#!/usr/bin/env bash
# L'assistant d'installation de Tivi : un double-clic, puis une question à la fois.
# Il pose les questions et explique les erreurs ; tout le travail est fait par install.sh.
#
# Il ne désinstalle rien. Il ne coupe jamais le mode développeur sans prévenir : cela peut effacer Tivi.
ici="$(cd "$(dirname "$0")" && pwd)" || exit 1
moteur="$ici/fichiers/install.sh"
[ -f "$moteur" ] || moteur="$ici/../../install.sh"

gras=$'\033[1m' rose=$'\033[1;35m' vert=$'\033[32m' jaune=$'\033[33m' normal=$'\033[0m'
dire() { printf '  %s\n' "$@"; }
bien() { printf '  %s✓%s %s\n' "$vert" "$normal" "$1"; }
attention() { printf '\n  %s⚠ %s%s\n' "$jaune" "$1" "$normal"; shift; [ $# -eq 0 ] || dire "$@"; }
titre() { printf '\n\n%s━━ Étape %s sur 4 : %s%s\n\n' "$rose" "$1" "$2" "$normal"; }

if [ ! -f "$moteur" ]; then
  printf '\n'
  dire "Il manque le dossier « fichiers », livré avec cet assistant." \
    "Ouvrez de nouveau le fichier .zip par un double-clic, puis lancez" \
    "« Installer Tivi » depuis le dossier qui apparaît, sans le déplacer seul."
  exit 1
fi
# shellcheck source=/dev/null
TIVI_FONCTIONS=1 . "$moteur"
# Les étapes du moteur ont leurs propres numéros : ils ne sont pas montrés ici.
etape() { :; }

ATTENTE="${TIVI_ATTENTE:-180}"
memoire="$HOME/.tivi-installation"
TV='' ARCH='' ICI='' DEJA='' TMP="$(mktemp -d /tmp/tivi.XXXXXX)" || exit 1
# Toute fin non prévue (Ctrl + C, fenêtre fermée) passe aussi par là.
FINI=''
au_revoir() {
  rm -rf "$TMP"
  [ -z "$FINI" ] || return
  printf '\n\n'
  dire "On s'arrête ici. Rien n'est perdu." \
    "Pour continuer, double-cliquez de nouveau sur « Installer Tivi » : je reprendrai où nous en sommes."
  printf '\n'
}
trap au_revoir EXIT

# Ce qui est retenu d'une fois à l'autre : l'adresse de la télé et la dernière étape, rien d'autre.
retenir() {
  mkdir -p "$memoire" && {
    [ ! -f "$memoire/etat" ] || grep -v "^$1=" "$memoire/etat"
    echo "$1=$2"
  } >"$memoire/nouveau" && mv "$memoire/nouveau" "$memoire/etat"
}
retenu() { [ ! -f "$memoire/etat" ] || sed -n "s/^$1=//p" "$memoire/etat"; }

pause() { exit 1; }
abandon() {
  attention "$@"
  pause
}

# Une réponse au clavier. Fenêtre fermée ou clavier absent : on s'arrête proprement.
lire() {
  printf '\n  %s%s%s ' "$gras" "$1" "$normal"
  # Un programme à part : avec « read », le bash de macOS ignore parfois Ctrl + C jusqu'à la touche Entrée.
  REPONSE="$(head -n 1 </dev/tty)" || pause
}
FAIT="Quand c'est fait, appuyez sur Entrée."
entree() { lire "${1:-$FAIT}"; }
choisir() {
  local n=0 proposition erreurs=0
  printf '\n  %s%s%s\n\n' "$gras" "$1" "$normal"
  shift
  for proposition in "$@"; do
    n=$((n + 1))
    dire "  $n. $proposition"
  done
  while :; do
    lire "Tapez le numéro, puis Entrée :"
    CHOIX="$(printf '%s' "$REPONSE" | tr -d ' .')"
    case "$CHOIX" in [1-9]) [ "$CHOIX" -le $n ] && return ;; esac
    erreurs=$((erreurs + 1))
    [ $erreurs -lt 8 ] || pause
    dire "Je n'ai pas compris. Il faut un chiffre entre 1 et $n."
  done
}
site() { open "$1" >/dev/null 2>&1 || dire "Ouvrez cette page dans votre navigateur : $1"; }
internet() { curl -s -m 8 -o /dev/null https://developer.amazon.com || curl -s -m 8 -o /dev/null https://github.com; }
exiger_internet() {
  until internet; do
    attention "Ce Mac n'a pas accès à internet." "Vérifiez le Wi-Fi, en haut à droite de l'écran du Mac."
    entree "Quand internet marche, appuyez sur Entrée."
  done
}

# ---------------------------------------------------------------- 1. Le Mac
le_mac() {
  local libre
  titre 1 "préparer le Mac"
  export PATH="$HOME/vega/bin:$PATH"
  if ! command -v vega >/dev/null || ! limite 60 vega exec vda version >/dev/null 2>&1 </dev/null; then
    exiger_internet
    libre="$(df -g "$HOME" | awk 'NR == 2 {print $4}')"
    [ "${libre:-99}" -ge 8 ] || abandon "Il ne reste que $libre Go sur ce Mac." \
      "Les outils d'Amazon prennent environ 4 Go : libérez au moins 8 Go, par exemple en vidant la corbeille."
    dire "Amazon demande ses propres outils pour installer une app sur la télé." \
      "Le téléchargement est gros : comptez 10 à 30 minutes, une seule fois." \
      "Amazon pose ses questions en anglais. Lisez-les ; « y » veut dire oui."
    if [ "$(uname -m)" = arm64 ] && ! arch -x86_64 /usr/bin/true 2>/dev/null; then
      printf '\n'
      dire "Apple va d'abord proposer « Rosetta », dont ces outils ont besoin." \
        "Pour accepter sa licence, tapez A puis Entrée."
      softwareupdate --install-rosetta </dev/tty || attention "Rosetta n'a pas été installé." "Je continue : Amazon dira si c'est gênant."
    fi
  fi
  while [ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null </dev/null || echo 0)" -lt 20 ]; do
    if command -v brew >/dev/null; then break; fi # le moteur propose alors de l'installer lui-même
    attention "Il manque Node.js, un programme gratuit." \
      "J'ouvre son site. Cliquez sur le bouton « macOS Installer (.pkg) »," \
      "ouvrez le fichier téléchargé, puis cliquez sur Continuer jusqu'à la fin."
    entree "Appuyez sur Entrée pour ouvrir le site."
    site https://nodejs.org/fr/download
    entree "Quand Node.js est installé, appuyez sur Entrée."
    hash -r
  done
  until (outils); do
    choisir "Cette étape n'a pas marché. Que voulez-vous faire ?" "Réessayer" "Arrêter pour l'instant"
    [ "$CHOIX" = 1 ] || pause
    exiger_internet
  done
}

# ---------------------------------------------------------------- 2. Trouver la télé
adresse_valable() {
  printf '%s' "$1" | awk -F. 'NF != 4 {exit 1} {for (i = 1; i <= 4; i++) if ($i !~ /^[0-9]+$/ || $i > 255) exit 1}'
}
# Le Mac et cette adresse sont-ils sur le même réseau ? Sinon, affiche l'adresse du Mac.
autre_reseau() {
  node -e '
    const number = (a) => a.split(".").reduce((n, part) => n * 256 + Number(part), 0);
    const own = Object.values(require("node:os").networkInterfaces()).flat()
      .filter((a) => a.family === "IPv4" && !a.internal);
    const same = own.some(({address, cidr}) => {
      const size = 2 ** (32 - (Number(cidr?.split("/")[1]) || 24));
      return Math.floor(number(address) / size) === Math.floor(number(process.argv[1]) / size);
    });
    if (!same) console.log(own[0]?.address ?? "aucune");
  ' "$1" </dev/null
}
# Une adresse connue : l'ancienne connexion est d'abord oubliée, car elle ne survit pas à un redémarrage.
essayer() {
  ARCH="$(architecture "$1")"
  if [ -z "$ARCH" ]; then
    limite 10 vega exec vda disconnect "$1:5555" >/dev/null 2>&1 </dev/null
    ARCH="$(architecture "$1")"
  fi
  [ -n "$ARCH" ] && TV="$1"
}
chercher_partout() {
  local ancienne
  ancienne="$(retenu adresse)"
  if [ -n "$ancienne" ] && essayer "$ancienne"; then return 0; fi
  trouver ''
}
# Après un redémarrage de la télé : elle met une à deux minutes à revenir.
attendre() {
  local fin=$((SECONDS + ATTENTE))
  dire "" "Je cherche la télé. Cela peut prendre 3 minutes, ne touchez à rien…"
  while :; do
    if [ -n "${1:-}" ]; then essayer "$1" && return 0; fi
    chercher_partout && return 0
    [ $SECONDS -lt $fin ] || return 1
    sleep 3
  done
}

demander_adresse() {
  local mac
  while :; do
    printf '\n'
    dire "Cherchons son adresse. Sur la télé, ouvrez :" "" \
      "  Paramètres  >  Ma Fire TV  >  À propos  >  Réseau" "" \
      "Cherchez « Adresse IP » : quatre nombres séparés par des points, comme 192.168.1.20."
    lire "Tapez cette adresse, puis Entrée (ou juste Entrée si vous ne la trouvez pas) :"
    ADRESSE="$(printf '%s' "$REPONSE" | tr ',;' '..' | tr -d ' ')"
    ADRESSE="${ADRESSE%:5555}"
    [ -n "$ADRESSE" ] || return 1
    if ! adresse_valable "$ADRESSE"; then
      dire "Ce n'est pas une adresse complète. Il faut quatre nombres et trois points."
      continue
    fi
    mac="$(autre_reseau "$ADRESSE")"
    [ -n "$mac" ] || return 0
    attention "La télé et ce Mac ne sont pas sur le même Wi-Fi." \
      "Adresse de la télé : $ADRESSE" "Adresse de ce Mac  : $mac" "" \
      "Sur la télé, ouvrez Paramètres > Réseau et choisissez le même Wi-Fi que le Mac." \
      "Évitez un Wi-Fi « invité » : il empêche les appareils de se parler."
    entree
  done
}

# ---------------------------------------------------------------- 3. Préparer la télé
redemarrage_simple() {
  printf '\n'
  dire "Commençons par un simple redémarrage de la télé. Il n'efface rien." "" \
    "  Paramètres  >  Ma Fire TV  >  Redémarrer" "" \
    "Attendez de revoir l'accueil."
  entree
  attendre
}

connexion_reseau() {
  printf '\n'
  dire "Il faut autoriser la connexion par le Wi-Fi. Sur la télé, ouvrez :" "" \
    "  Paramètres  >  Ma Fire TV  >  Options pour les développeurs" \
    "  >  Mode de connexion (Connection Mode)  >  TCP/IP" "" \
    "Choisissez le port standard 5555, puis Continuer." \
    "La télé redémarre : attendez de revoir l'accueil." \
    "Si TCP/IP est déjà choisi, ne changez rien."
  entree
  attendre "${ADRESSE:-}"
}

compte_amazon() {
  choisir "Avez-vous un compte développeur Amazon ? Il est gratuit, et Amazon l'exige." "Oui" "Non, ou je ne sais pas"
  if [ "$CHOIX" = 2 ]; then
    printf '\n'
    dire "J'ouvre le site d'Amazon, en anglais." \
      "  1. Cliquez sur « Sign in » et utilisez votre compte Amazon habituel." \
      "  2. Remplissez la fiche demandée (nom, pays, téléphone) jusqu'au bout." \
      "  3. Aucun paiement n'est nécessaire. Si on vous en demande un, arrêtez."
    entree "Appuyez sur Entrée pour ouvrir le site."
    site https://developer.amazon.com/dashboard
    entree "Quand votre compte est prêt, appuyez sur Entrée."
  fi
}
se_connecter() {
  printf '\n'
  dire "Votre navigateur va s'ouvrir sur une page d'Amazon." \
    "Connectez-vous, cliquez sur « Allow » (Autoriser), puis revenez à cette fenêtre."
  entree "Appuyez sur Entrée pour l'ouvrir."
  exiger_internet
  until connexion_amazon; do
    attention "La connexion à Amazon n'a pas abouti." "Vérifiez que vous avez bien cliqué sur « Allow »."
    choisir "Que voulez-vous faire ?" "Réessayer" "Arrêter pour l'instant"
    [ "$CHOIX" = 1 ] || pause
    exiger_internet
  done
  bien "Compte Amazon connecté"
}

activer() {
  local code refus=0 relances=0 depuis=0
  if [ -n "$DEJA" ]; then
    attention "Si Tivi était déjà sur cette télé, ses favoris et son historique peuvent être effacés." \
      "Cela arrive quand le mode développeur a été coupé puis remis."
    choisir "Voulez-vous continuer ?" "Oui, continuer" "Non, arrêter"
    [ "$CHOIX" = 1 ] || pause
  fi
  # Le compte d'abord : le code de la télé ne vaut que cinq minutes.
  compte_amazon
  se_connecter
  printf '\n'
  dire "Maintenant, sur la télé, ouvrez :" "" "  Paramètres  >  Ma Fire TV  >  À propos" "" \
    "La première ligne est le nom de la télé. Placez-vous dessus" \
    "et appuyez 7 fois de suite sur le bouton rond (OK)." \
    "Appuyez ensuite une fois sur Retour." "" \
    "Si vous lisez « Fire OS » sur cette page, ce modèle ne peut pas recevoir Tivi."
  entree
  printf '\n'
  dire "Toujours sur la télé :" "" "  Options pour les développeurs  >  Mode développeur  >  Continuer" "" \
    "Un code de 6 caractères s'affiche. Il ne marche que 5 minutes."
  while :; do
    if [ -z "${code:-}" ]; then
      lire "Tapez ce code, puis Entrée (ou juste Entrée si la télé affiche « Activé ») :"
      code="$(printf '%s' "$REPONSE" | tr -d ' ' | tr '[:lower:]' '[:upper:]')"
      if [ -z "$code" ]; then
        bien "Le mode développeur est déjà activé"
        break
      fi
      if ! printf '%s' "$code" | grep -qE '^([A-Z0-9]{6}|[A-Z0-9]{3}-[A-Z0-9]{3})$'; then
        dire "Le code a 6 lettres ou chiffres. Regardez de nouveau la télé."
        code=''
        continue
      fi
      depuis=$SECONDS
    fi
    printf '\n'
    activer_code "$code"
    case $? in
      0)
        bien "La télé est activée. Elle redémarre : attendez de revoir l'accueil."
        break
        ;;
      2)
        relances=$((relances + 1))
        if [ $relances -gt 2 ]; then
          abandon "Amazon ne reconnaît toujours pas votre compte développeur." \
            "Souvent, la fiche du compte n'est pas terminée. Ouvrez developer.amazon.com," \
            "connectez-vous et remplissez tout ce qui est demandé, puis revenez."
        fi
        attention "Votre connexion à Amazon n'est plus valable (« Failed to fetch vendors »)." \
          "Ce n'est pas grave : je vous déconnecte, puis vous vous reconnectez."
        vega devmode logout >/dev/null 2>&1 </dev/null
        se_connecter
        # Encore valable : le même code resservira. Sinon, il en faut un neuf.
        [ $((SECONDS - depuis)) -lt 240 ] && continue
        ;;
      4)
        attention "Amazon n'a pas répondu."
        exiger_internet
        [ $((SECONDS - depuis)) -lt 240 ] && continue
        ;;
      *)
        refus=$((refus + 1))
        if [ $refus -ge 4 ]; then
          abandon "Amazon refuse encore le code." \
            "Un compte développeur peut activer 20 appareils au plus." \
            "Sinon, attendez une heure et réessayez avec un nouveau code."
        fi
        attention "Amazon a refusé ce code. Il a expiré après 5 minutes, ou une lettre est fausse."
        ;;
    esac
    code=''
    printf '\n'
    dire "Il faut un nouveau code. Sur la télé : touche Retour," "puis Mode développeur > Continuer."
  done
  retenir etape reseau
}

# Le mode développeur est activé, mais la télé ne répond pas.
dernier_recours() {
  attention "La télé ne répond toujours pas, alors que son mode développeur est activé."
  while :; do
    choisir "Que voulez-vous faire ?" \
      "Redémarrer la télé et la box internet, puis réessayer (n'efface rien)" \
      "Donner de nouveau l'adresse de la télé" \
      "Arrêter pour l'instant" \
      "Couper puis remettre le mode développeur (peut effacer Tivi)"
    case "$CHOIX" in
      1)
        entree "Quand la télé affiche de nouveau l'accueil, appuyez sur Entrée."
        attendre "${ADRESSE:-}" && return
        ;;
      2) demander_adresse && attendre "$ADRESSE" && return ;;
      3) pause ;;
      4)
        attention "Cela peut effacer Tivi de la télé, avec vos playlists, vos favoris et votre historique." \
          "Je ne pourrai pas les récupérer. Essayez d'abord le premier choix."
        lire "Pour continuer quand même, tapez EFFACER. Sinon, appuyez sur Entrée :"
        if [ "$REPONSE" = EFFACER ]; then
          printf '\n'
          dire "Sur la télé : Options pour les développeurs > Mode développeur > Continuer." \
            "La télé redémarre et le mode développeur est coupé."
          entree
          DEJA=''
          activer
          connexion_reseau && return
        fi
        ;;
    esac
    dire "" "Pas encore trouvée."
  done
}

la_tele() {
  titre 2 "trouver la télé"
  dire "La télé doit être allumée, sur le même Wi-Fi que ce Mac."
  entree "Quand c'est bon, appuyez sur Entrée."
  dire "" "Je cherche la télé sur votre réseau…"
  if chercher_partout; then
    bien "Télé trouvée ($TV)"
    retenir adresse "$TV"
    return
  fi
  dire "Je ne la trouve pas encore. C'est normal la première fois."

  titre 3 "préparer la télé"
  ADRESSE=''
  if [ "$(retenu etape)" = reseau ]; then
    dire "La dernière fois, le mode développeur venait d'être activé. Il reste un réglage."
    connexion_reseau || { demander_adresse && attendre "$ADRESSE"; } || dernier_recours
  else
    choisir "Tivi a-t-elle déjà été installée sur cette télé ?" "Non, c'est la première fois" "Oui" "Je ne sais pas"
    if [ "$CHOIX" = 1 ]; then
      activer
      connexion_reseau || { demander_adresse && attendre "$ADRESSE"; } || dernier_recours
    else
      DEJA=1
      redemarrage_simple || { demander_adresse && essayer "$ADRESSE"; } || {
        printf '\n'
        dire "Regardons un réglage, sans rien changer. Sur la télé, ouvrez :" "" \
          "  Paramètres  >  Ma Fire TV  >  Options pour les développeurs"
        choisir "Que lisez-vous à côté de « Mode développeur » ?" "Activé" "Désactivé" \
          "Je ne trouve pas « Options pour les développeurs »"
        if [ "$CHOIX" = 1 ]; then
          dire "" "Très bien. Ne le coupez pas."
        else
          activer
        fi
        connexion_reseau || dernier_recours
      }
    fi
  fi
  bien "Télé trouvée ($TV)"
  retenir adresse "$TV"
}

# ---------------------------------------------------------------- 4. Installer
installer_tivi() {
  local depot='' passerelle="$HOME/tivi/passerelle" copie='' gardee='' travail statut ouverte='' journal="$TMP/journal"
  titre 4 "installer Tivi"
  if [ -f "$ici/fichiers/SHA256SUMS" ]; then
    # Un chemin sans espace ni accent, que curl sait lire.
    mkdir "$TMP/depot" && cp "$ici"/fichiers/* "$TMP/depot/" && depot="file://$TMP/depot"
  else
    exiger_internet
  fi
  dire "Tivi va s'installer par-dessus l'ancienne version, s'il y en a une." \
    "Vos playlists, vos favoris et votre historique restent." \
    "Si quelqu'un regarde la télé, attendez la fin : l'image peut se couper."
  entree "Quand la télé est libre, appuyez sur Entrée."
  ! curl -fs -m 2 http://127.0.0.1:4780/tv/hello >/dev/null 2>&1 || ouverte=1
  if [ -d "$passerelle" ]; then
    copie="$passerelle - avant $(date '+%Y-%m-%d %Hh%Mm%S')"
    cp -R "$passerelle" "$copie" || abandon "Je n'ai pas pu garder une copie de la passerelle : rien n'a été changé." \
      "Vérifiez qu'il reste de la place sur ce Mac."
  fi
  while :; do
    printf '\n  Installation'
    (
      [ -z "$depot" ] || export TIVI_DEPOT="$depot"
      TIVI_SANS_QUESTION=1 limite 600 bash "$moteur" --tv "$TV"
    ) >"$journal" 2>&1 </dev/null &
    travail=$!
    while kill -0 $travail 2>/dev/null; do
      printf '.'
      sleep 2
    done
    wait $travail
    statut=$?
    printf '\n\n'
    [ $statut -ne 0 ] || break
    if grep -q 'version plus récente' "$journal"; then
      bien "La télé a déjà une version plus récente. Je n'ai rien changé."
      break
    fi
    if grep -q 'version personnelle' "$journal"; then
      bien "La télé a une version personnelle de Tivi. Je n'ai rien changé."
      dire "La version publique ne lit pas le son DTS ni Dolby TrueHD, que la vôtre peut lire."
      break
    fi
    if grep -q 'Aucune Fire TV' "$journal"; then
      attention "La télé ne répond plus." "Elle est peut-être en veille : appuyez sur la touche Accueil de sa télécommande."
    elif grep -q 'est abîmé' "$journal"; then
      attention "Un fichier de Tivi est abîmé : je ne l'ai pas installé." \
        "S'il vient d'un .zip, supprimez ce dossier et téléchargez-le de nouveau."
    elif grep -q 'Aucune version publiée' "$journal"; then
      attention "Je n'arrive pas à télécharger Tivi." "Vérifiez internet sur ce Mac."
    elif grep -q "a refusé l'installation" "$journal"; then
      attention "La télé a refusé l'installation. L'ancienne version, s'il y en a une, est toujours là." \
        "Redémarrez la télé (Paramètres > Ma Fire TV > Redémarrer) : cela n'efface rien." \
        "Vérifiez aussi qu'il lui reste de la place. Ne désinstallez pas Tivi : vous perdriez vos favoris." ""
      dire "Réponse de la télé :"
      grep -A 4 "a refusé l'installation" "$journal" | tail -n +2 | cut -c1-160
    elif [ $statut -ge 128 ]; then
      attention "L'installation dure trop longtemps : je l'ai arrêtée." "Redémarrez la télé, cela n'efface rien."
    else
      attention "L'installation n'a pas marché. Voici le message :"
      tail -n 4 "$journal" | cut -c1-160
    fi
    choisir "Que voulez-vous faire ?" "Réessayer" "Arrêter pour l'instant"
    if [ "$CHOIX" = 2 ]; then
      [ -z "$copie" ] || ! diff -rq "$passerelle" "$copie" >/dev/null || rm -rf "$copie"
      pause
    fi
  done
  # La copie ne sert à rien si la passerelle n'a pas changé.
  if [ -n "$copie" ] && diff -rq "$passerelle" "$copie" >/dev/null; then
    rm -rf "$copie"
    copie=''
  fi
  retenir etape fini
  ! grep -q 'tivi est installé' "$journal" || bien "Tivi est installée sur la télé"
  if grep -q 'elle est gardée' "$journal"; then
    gardee=1
    bien "La passerelle de ce Mac est plus à jour que celle-ci : je l'ai gardée"
  fi
  ! grep -q 'déjà installée' "$journal" || bien "Cette version de Tivi était déjà sur la télé"

  printf '\n\n%s━━ C'"'"'est fini%s\n\n' "$rose" "$normal"
  dire "Sur la télé, Tivi est ouverte. Vous la retrouverez aussi dans vos apps." "" \
    "Pour ajouter votre abonnement avec votre téléphone, sur le même Wi-Fi :" "" \
    "  1. Sur la télé, ouvrez Réglages > Passerelle web." \
    "  2. Scannez le QR code avec le téléphone, ou ouvrez l'adresse affichée." \
    "  3. Si la page demande un code, tapez celui de la télé." "" \
    "Gardez Tivi ouverte sur la télé pendant ce temps. Ce Mac ne sert plus : vous pouvez l'éteindre."
  if [ -n "$ouverte" ] && [ -z "$gardee" ]; then
    attention "L'ancienne passerelle est encore ouverte sur ce Mac." \
      "Fermez sa fenêtre du Terminal, puis double-cliquez sur « Passerelle tivi »" "dans le dossier tivi/passerelle de votre dossier personnel."
  fi
  [ -z "$copie" ] || dire "" "Une copie de l'ancienne passerelle est gardée dans le dossier tivi."
  printf '\n'
  dire "Pour mettre Tivi à jour plus tard, relancez simplement cet assistant." \
    "Vous pouvez fermer cette fenêtre."
  printf '\n'
  FINI=1
}

principal() {
  [ -t 1 ] && printf '\033[2J\033[H'
  printf '\n%s  Installer Tivi sur votre Fire TV%s\n\n' "$rose" "$normal"
  if [ "$(uname -s)" != Darwin ]; then
    abandon "Cet assistant est fait pour Mac." "Sous Linux, utilisez la commande du guide d'installation."
  fi
  if [ -n "$(retenu etape)$(retenu adresse)" ]; then
    dire "Bon retour ! Je saute ce qui est déjà fait."
  else
    dire "Je vous guide pas à pas. Je pose une question à la fois." \
      "La première fois, comptez une demi-heure. Vous pouvez vous arrêter quand vous voulez :" \
      "fermez la fenêtre, puis relancez-moi plus tard."
  fi
  le_mac
  la_tele
  installer_tivi
}
principal
