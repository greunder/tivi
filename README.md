<p align="center"><img src="docs/images/entete.png" alt="tivi"></p>

<h1 align="center">Tivi</h1>

<p align="center">Lecteur IPTV pour Fire TV sous <strong>Vega OS</strong> et pour <strong>Android TV</strong> : TV en direct, films, séries, guide et replay,<br>
avec une page web pour tout régler depuis un téléphone.</p>

<p align="center">
<a href="https://github.com/greunder/tivi/releases">Télécharger</a> ·
<a href="docs/INSTALLATION.md">Installation</a> ·
<a href="docs/UTILISATION.md">Mode d'emploi</a> ·
<a href="CHANGELOG.md">Versions</a>
</p>

> [!WARNING]
> **Projet à but éducatif.** tivi est un lecteur vide : il ne fournit aucune chaîne, aucun film ni aucun abonnement.
> Il **ne doit pas être utilisé pour regarder du contenu illégal** ; n'y ajoutez que des sources auxquelles vous avez
> légalement droit. L'auteur n'encourage aucun usage illégal ou malveillant, et chacun est responsable de l'usage qu'il
> en fait. [Avertissement complet](AVERTISSEMENT.md) · [Disclaimer in English](AVERTISSEMENT.md#disclaimer)

## Installer

### Fire TV sous Vega OS

**Sur un Mac**, un assistant vous guide, une question à la fois :
[télécharger Installer-Tivi.zip](https://github.com/greunder/tivi/releases/download/v1.2.4/Installer-Tivi.zip), ouvrez-le,
puis double-cliquez sur « Installer Tivi ». Le [guide illustré](docs/INSTALLATION.md) montre chaque étape.

**Avec une commande**, sur Mac ou Linux, au même réseau que la Fire TV :

```bash
curl -fsSL https://raw.githubusercontent.com/greunder/tivi/v1.2.4/install.sh |
TIVI_DEPOT=https://github.com/greunder/tivi/releases/download/v1.2.4 \
bash
```

La commande installe ce qui manque, trouve la Fire TV, et y installe tivi. La première fois,
elle vous guide pour activer le mode développeur de la clé, qui demande un compte développeur Amazon gratuit.
Relancez-la pour mettre à jour.

- [Guide d'installation illustré](docs/INSTALLATION.md).
- [En cas de problème](docs/EN-CAS-DE-PROBLEME.md).
- [Mode d'emploi](docs/UTILISATION.md) de l'app et de la passerelle web.

### Android TV et Google TV

Téléchargez [Tivi-AndroidTV.apk](https://github.com/greunder/tivi/releases/download/v1.2.4/Tivi-AndroidTV.apk) et installez-le sur la télé : le
[guide](docs/INSTALLATION.md#android-tv-et-google-tv) explique comment. Il faut Android 8 ou plus.

### Ce qu'il faut

| | |
|---|---|
| Fire TV | sous **Vega OS** (Fire TV Stick 4K Select, par exemple). Les modèles sous Fire OS ne conviennent pas. |
| Ordinateur, pour la Fire TV | macOS ou Linux. Les outils d'Amazon n'existent pas pour Windows. |
| Source | un compte **Xtream** ou une playlist **M3U** |

## Ce que fait tivi

- **TV en direct** : catégories, favoris, aperçu, guide des programmes.
- **Replay** : remontez dans le guide et lancez un programme passé, si votre fournisseur l'archive.
- **Films et séries** : affiches, résumés, reprise de lecture, épisodes à la suite.
- **Lecteur** : pistes audio et vidéo, sous-titres et leur taille, format de l'image, durée des sauts au choix.
- **Recherche** : un seul champ pour les chaînes, les films et les séries.
- **Tri** : retirez les catégories et les chaînes inutiles, sur la télé ou depuis un téléphone.
- **Passerelle web** : playlists, catégories, TMDB et réglages depuis un téléphone. La télé affiche la page elle-même ; un
  code suffit, sans ordinateur.

![Premier écran de tivi](docs/images/premier-ecran.png)

## Vie privée

Vos identifiants restent sur la télé et, si vous choisissez la passerelle d'un ordinateur, sur cet ordinateur. tivi n'a ni compte,
ni serveur, ni statistiques. L'app ne contacte que vos sources, TMDB si vous donnez une clé, et cette passerelle.
Elle cherche les nouvelles versions de tivi sur GitHub.
Voyez la [politique de confidentialité](CONFIDENTIALITE.md).

## Fonctionnement du code

- `src/App.tsx` affiche la page de `assets/` dans la WebView de Vega.
- `src/relay.ts` envoie les requêtes que la WebView refuse (serveurs sans en-têtes CORS).
- `natif/film/` passe à la page, sur la télé même, les films de ces serveurs. À compiler avant l'app :
  `npm run natif`.
- `android/` est l'app Android TV : la même interface, sans bibliothèque ajoutée.
- `web/remux/` lit les films et épisodes (MKV, MP4) dans la page : une seule connexion au serveur,
  l'image est copiée telle quelle et le son Dolby Digital ou MP3 est décodé puis converti en Opus.
  `web/build.sh` le compile vers `assets/remux.js`. Il permet de choisir la piste audio
  et vidéo, et lit les sous-titres texte des MKV.
- `passerelle/` est la passerelle web : playlists, catégories, TMDB et réglages, depuis un ordinateur
  ou un téléphone (voir plus bas).
- `src/player/` est le lecteur vidéo natif de Vega OS. Il prend le relais quand la page ne peut pas
  lire un fichier. La TV en direct est lue par la page.
- `src/back.ts` confie la touche Retour à la page : sans cela, Vega OS ferme l'app.
- `web/tivi.patch` contient toutes les modifications d'IPTVnator : pont avec l'app, HLS et
  MPEG-TS, guide XMLTV des playlists M3U, touches de la télécommande Fire TV, français.
- `web/UPSTREAM` est la version d'IPTVnator utilisée. `web/build.sh` régénère `assets/`.

## Compiler

```bash
npm install
```

```bash
npm run build:release
```

Les paquets sont dans `build/<architecture>-release/`. Fire TV Stick : `armv7`.

Pour Android TV, avec le SDK Android, une copie d'IPTVnator modifiée par `web/tivi.patch` et votre propre clé de signature :

```bash
TIVI_CLE=ma-cle.keystore android/build.sh chemin/iptvnator Tivi-AndroidTV.apk
```

## Passerelle web

La télé la sert elle-même : Réglages, Passerelle web, puis scannez le QR code. Le serveur est dans `natif/serveur/` et
`src/gateway.ts` (Fire TV), et dans `android/` (Android TV). Celle d'un ordinateur est facultative, pour partager des
playlists entre plusieurs télés :

```bash
npm run passerelle
```

La page s'ouvre dans le navigateur ; sur un Mac, un double-clic sur `passerelle/Passerelle tivi.command`
suffit. Sur la télé : Réglages, Passerelle web, « Utiliser plutôt la passerelle d'un ordinateur », puis scannez le QR code. Les changements passent ensuite dans les deux sens, tant que la passerelle est ouverte ; la télé
garde ses réglages quand elle ne l'est pas.

L'onglet « Chaînes et catégories » retire de la télé les catégories de chaînes, de films et de séries que
vous cochez, ou des chaînes une par une. Tout peut y être remis.

Les identifiants et la clé TMDB sont enregistrés sur l'ordinateur dans `~/.tivi/passerelle.json`,
lisible par vous seul, et ne sont jamais renvoyés à la page. Le lien de la page contient une clé d'accès :
ne le partagez pas.

## Télécommande

- **OK maintenu** sur une chaîne : regarder, favoris, programmes et replay, retirer de la liste.
  Sur une catégorie : la retirer. Les chaînes retirées se réaffichent depuis ce menu ou la passerelle.
- Les titres que certains fournisseurs glissent parmi les chaînes (« -•★● FR | TNT FRANCE | FR ●★•- ») ne sont pas
  affichés.
- **Deux appuis rapides sur Retour**, chaîne en fond : retour direct au plein écran (la clé ne signale pas la durée
  d'un appui sur Retour).
- **Gauche** dans le guide remonte dans les programmes passés. ↺ signale ceux que le fournisseur
  garde : OK les lance, avec pause et saut dans le temps.

## Essayer sur un ordinateur

Une Fire TV simulée, avec sa télécommande et votre propre abonnement :

```bash
npm run preview
```

Le fichier produit, `build/tivi-apercu.mjs`, se lance aussi seul avec Node.js 20 ou plus.
L'aperçu utilise le lecteur du navigateur, pas celui de Vega OS.

## Publier une version

```bash
npm run build:release && outils/publication.sh
```

Les fichiers de `build/publication/` vont dans une version GitHub : `install.sh` télécharge la dernière. Une
pré-version n'est pas prise pour la dernière : son assistant doit contenir les paquets, comme le fait
`outils/installation/paquet.sh SORTIE.zip DOSSIER GUIDE.pdf`.

## Limites connues

- Sur l'accueil de la Fire TV, tivi n'a pas de grande image quand on la survole : Amazon ne la prend que dans les fiches
  de sa boutique. `docs/images/banniere-1920x1080.png` est prête à ce format.
- Le son Dolby Digital est converti en stéréo, sans Atmos. Le DTS, le Dolby TrueHD et le MP2 ne sont pas décodés :
  un autre son du fichier est lu s'il existe, sinon l'image seule, et tivi le dit.
- Les AVI en MPEG-4 (DivX, Xvid) ne sont pas lus : la Fire TV n'a pas le décodeur.
- Les portails Stalker ont besoin d'un serveur IPTVnator sur le réseau local.
- Les images 4K gardent leur format : la Fire TV ne sait ni les zoomer ni les étirer sans saccades.
- Les sous-titres image (PGS, VobSub) et ceux des MP4 ne sont pas affichés.
- Le replay dépend du fournisseur. Il n'existe que pour les comptes Xtream et les chaînes archivées.
- Le téléphone et la télé doivent être sur le même réseau local, et tivi ouverte. Les échanges sont chiffrés, mais la page
  elle-même n'est pas en https : ne l'utilisez pas sur un Wi-Fi public.
- Le HTTP non chiffré est autorisé, car la plupart des serveurs IPTV n'offrent rien d'autre.

## Signaler un problème

Ouvrez une [demande](https://github.com/greunder/tivi/issues) avec la version de tivi, le modèle de la télé et ce que
vous faisiez. **N'y mettez jamais** l'adresse de votre playlist, votre identifiant ou votre mot de passe.

## Licence

[MIT](LICENSE). L'interface est une version modifiée de l'application TV
d'[IPTVnator](https://github.com/4gray/iptvnator) ([licence MIT](web/LICENSE-IPTVnator.md), © 4gray). Ce projet n'est
ni affilié à IPTVnator ni approuvé par ses auteurs. Les autres bibliothèques sont citées dans
[THIRD-PARTY.md](web/THIRD-PARTY.md).
