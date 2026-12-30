# Installer Tivi pas à pas

Un assistant vous guide depuis votre Mac. Il pose une question à la fois et vous dit quoi faire sur la télé. La première
fois, comptez une demi-heure, surtout du téléchargement.

Un souci ? Voyez [En cas de problème](EN-CAS-DE-PROBLEME.md).

## Avant de commencer

Il vous faut :

- **Une Fire TV sous Vega OS** (pour Android TV, voyez [plus bas](#android-tv-et-google-tv)), comme la Fire TV Stick 4K Select. Les modèles sous Fire OS ne peuvent pas ouvrir Tivi.
  Regardez le nom du système dans **Paramètres > Ma Fire TV > À propos**.
- **Un Mac** sur le **même Wi-Fi** que la télé, avec au moins 8 Go libres. Pour Linux, voyez la fin de cette page.
- **Un compte développeur Amazon**, gratuit. Amazon l'exige pour installer une app hors de sa boutique. L'assistant vous
  aide à le créer.
- **Votre abonnement** : une playlist M3U ou un compte Xtream auquel vous avez légalement droit. Tivi ne fournit aucune
  chaîne : voyez l'[avertissement](../AVERTISSEMENT.md).

Si la télé est neuve, terminez d'abord sa mise en route : Wi-Fi, compte Amazon et mises à jour.

## 1. Ouvrir l'assistant

1. Téléchargez [Installer-Tivi.zip](https://github.com/greunder/tivi/releases/download/v1.2.4/Installer-Tivi.zip).
2. Double-cliquez sur le fichier téléchargé. Un dossier **Installer Tivi** apparaît.
3. Dans ce dossier, double-cliquez sur **Installer Tivi**.

### Si le Mac refuse de l'ouvrir

C'est normal : macOS bloque les fichiers dont il ne connaît pas l'auteur. Continuez seulement si le fichier vient bien de
cette page.

1. Cliquez sur **Terminé**, et non sur « Placer dans la corbeille ».

   ![Le message de macOS : cliquez sur Terminé](images/installation/mac-bloque.png)

2. Ouvrez le menu Apple, en haut à gauche, puis **Réglages Système**.
3. Cliquez sur **Confidentialité et sécurité**, puis descendez jusqu'à **Sécurité**.
4. Cliquez sur **Ouvrir quand même**. Ce bouton reste affiché environ une heure après l'essai.

   ![Réglages Système : le bouton Ouvrir quand même](images/installation/mac-ouvrir.png)

5. Tapez le mot de passe de votre Mac et confirmez. Vous n'aurez plus à le refaire.

Apple explique ces étapes [sur son site](https://support.apple.com/fr-fr/guide/mac-help/mh40616/mac). Si le Mac demande
l'accès au dossier Téléchargements pour le Terminal, acceptez.

## 2. Répondre aux questions

L'assistant s'ouvre dans une fenêtre noire ou blanche, le Terminal. Lisez, tapez votre réponse, puis appuyez sur **Entrée**.

![L'assistant pose une question à la fois](images/installation/assistant.png)

Vous pouvez fermer la fenêtre à tout moment. Double-cliquez de nouveau sur **Installer Tivi** : l'assistant reprend où vous
en étiez.

## 3. Préparer la télé, la première fois

L'assistant vous dit quand faire chaque geste. Les schémas donnent aussi les noms anglais, au cas où votre
télé les utilise.

**A. Afficher les options.** Ouvrez **Paramètres > Ma Fire TV > À propos**. Placez-vous sur le nom de la télé et appuyez
**7 fois sur OK**, puis une fois sur Retour.

![À propos : 7 fois OK sur le nom de la télé](images/installation/tele-a-propos.png)

**B. Demander le code.** Ouvrez **Options pour les développeurs > Mode développeur**, puis choisissez **Continuer**.

![Options pour les développeurs : Mode développeur](images/installation/tele-options.png)

**C. Taper le code sur le Mac.** Il a 6 caractères et ne marche que **5 minutes**. La télé redémarre ensuite.

![Le code affiché par la télé](images/installation/tele-code.png)

**D. Autoriser le Wi-Fi.** Ouvrez **Options pour les développeurs > Mode de connexion > TCP/IP**, gardez le port **5555**
et choisissez **Continuer**. La télé redémarre une dernière fois.

![Mode de connexion : TCP/IP](images/installation/tele-connexion.png)

> **Ne coupez plus le mode développeur ensuite.** Le couper puis le remettre peut effacer Tivi, avec vos playlists, vos
> favoris et votre historique. Un simple redémarrage de la télé n'efface rien.

## 4. Ajouter votre abonnement

Tivi s'ouvre sur la télé. Vous pouvez remplir ce formulaire à la télécommande.

![Premier écran de Tivi](images/premier-ecran.png)

C'est plus facile avec votre téléphone, sur le même Wi-Fi que la télé. L'ordinateur ne sert plus : vous pouvez l'éteindre.

1. Sur la télé, ouvrez **Réglages > Passerelle web** : l'adresse, un QR code et un code s'affichent.

   ![Réglages, Passerelle web : l'adresse, le QR code et le code](images/installation/tivi-passerelle.png)

2. Scannez le QR code avec l'appareil photo du téléphone et ouvrez le lien. Vous pouvez aussi taper l'adresse dans le
   navigateur du téléphone.
3. Si la page demande un code, tapez celui de la télé, puis **Ouvrir**.

   ![Sur le téléphone : le code de la télé, puis Ouvrir](images/installation/tel-code.png)

4. Ajoutez votre playlist sur cette page : elle arrive aussitôt sur la télé.

Gardez Tivi ouverte sur la télé pendant ce temps : c'est elle qui affiche la page. Chaque code ne sert qu'une fois. S'il ne
marche plus, tapez simplement le nouveau.

Vos films, séries et chaînes sont prêts. La suite est dans le [mode d'emploi](UTILISATION.md).

![La page Films, avec des titres inventés](images/installation/tivi-films.png)

## Mettre Tivi à jour

Relancez **Installer Tivi**. Tivi est remplacée sans être désinstallée : playlists, favoris et historique restent. Si vous
aviez installé la passerelle sur le Mac, elle est mise à jour aussi ; une passerelle plus récente que celle de l'assistant
est gardée telle quelle.

## Avec une seule commande, sur Mac ou Linux

Pour ceux qui connaissent le Terminal :

```bash
curl -fsSL https://raw.githubusercontent.com/greunder/tivi/v1.2.4/install.sh |
TIVI_DEPOT=https://github.com/greunder/tivi/releases/download/v1.2.4 \
bash
```

| Option | Effet |
|---|---|
| `--tv 192.168.1.20` | utiliser cette Fire TV sans la chercher |
| `--avec-passerelle` | installer aussi la [passerelle sur l'ordinateur](UTILISATION.md#la-passerelle-dun-ordinateur-facultative) |
| `--sans-passerelle` | ne pas toucher à celle qui est déjà sur l'ordinateur |
| `--sans-ouvrir` | installer sans rien ouvrir |
| `--paquet fichier.vpkg` | installer ce fichier au lieu de la dernière version |
| `--compiler` | compiler l'app, depuis une copie du projet |

Les options s'ajoutent ainsi :

```bash
curl -fsSL https://raw.githubusercontent.com/greunder/tivi/v1.2.4/install.sh |
TIVI_DEPOT=https://github.com/greunder/tivi/releases/download/v1.2.4 \
bash -s -- --tv 192.168.1.20
```

## Android TV et Google TV

Il faut Android 8 ou plus. Aucun ordinateur ni compte développeur n'est nécessaire. Les noms des menus changent un peu d'une
marque à l'autre.

1. Sur la télé, installez depuis Google Play une app qui ouvre une adresse, comme **Downloader**.
2. Dans cette app, ouvrez l'adresse ci-dessous. La télé télécharge Tivi.

   ```text
   https://github.com/greunder/tivi/releases/download/v1.2.4/Tivi-AndroidTV.apk
   ```

3. La télé demande une autorisation : ouvrez **Paramètres**, autorisez **cette app seulement** à installer des apps
   inconnues, puis revenez en arrière et choisissez **Installer**.
4. Ouvrez Tivi, puis ajoutez votre abonnement [avec votre téléphone](#4-ajouter-votre-abonnement).
5. Retirez ensuite l'autorisation donnée à l'étape 3 : elle ne sert plus.

Pour mettre Tivi à jour, installez la nouvelle version **par-dessus**, sans désinstaller : vos playlists, favoris et historique
restent. Si la télé répond que l'app n'est pas compatible ou est en conflit, arrêtez-vous et ne la désinstallez pas : cela
effacerait tout.

## Désinstaller

Sur l'accueil de la télé, maintenez OK sur l'icône de Tivi, puis supprimez l'app. Vos playlists, favoris et historique
seront effacés de la télé. Sur l'ordinateur, supprimez le dossier `~/.tivi-installation` et, si vous aviez installé la
passerelle, `~/tivi` et `~/.tivi`. Le dernier contient vos playlists enregistrées.

Quand vous n'installez plus rien, remettez **Mode de connexion** sur USB : en TCP/IP, un ordinateur de votre réseau peut se
connecter à la télé.
