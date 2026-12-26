# Installer tivi, du premier démarrage de la clé à la fin

Comptez une demi-heure la première fois, surtout du téléchargement. Les mises à jour prennent ensuite moins d'une minute.

## Ce qu'il faut

- Une **Fire TV sous Vega OS**, comme la Fire TV Stick 4K Select. Les anciennes Fire TV, sous Fire OS (Android), ne
  peuvent pas ouvrir tivi.
- Un ordinateur sous **macOS** ou **Linux**, sur le **même réseau** que la télé. Les outils d'Amazon n'existent pas pour
  Windows.
- Un **compte développeur Amazon**, gratuit : [developer.amazon.com](https://developer.amazon.com). Amazon l'exige pour
  installer une app hors de sa boutique.
- Votre propre playlist M3U ou compte Xtream, auquel vous avez **légalement droit**. tivi ne fournit aucune chaîne :
  voyez l'[avertissement](../AVERTISSEMENT.md).

Les menus ci-dessous portent leur nom officiel, en anglais. Votre télé les affiche dans sa langue, au même endroit.

## 1. Premier démarrage de la clé

1. Branchez la clé sur la prise HDMI de la télé et sur son **adaptateur secteur**, plutôt que sur l'USB de la télé.
2. Choisissez la bonne entrée HDMI, puis appuyez sur la touche Accueil de la télécommande pour l'associer.
3. Choisissez la langue, le Wi-Fi, puis connectez-vous à votre compte Amazon.
4. Laissez la clé se mettre à jour : **Settings > My Fire TV > About > Check for Updates**. Recommencez jusqu'à ce
   qu'il n'y ait plus rien à installer.

## 2. Lancer l'installation

Dans le terminal de l'ordinateur :

```bash
curl -fsSL https://raw.githubusercontent.com/greunder/tivi/main/install.sh | bash
```

Cette commande fait tout, à distance, par le réseau :

1. elle vérifie Node.js et les outils Vega d'Amazon, et propose d'installer ce qui manque ;
2. elle cherche la Fire TV sur votre réseau ;
3. elle télécharge tivi et contrôle que le fichier est intact ;
4. elle l'installe et l'ouvre sur la télé ;
5. elle installe et ouvre la passerelle web sur l'ordinateur.

## 3. La première fois : préparer la clé

Amazon impose de faire ces gestes sur la télé. Le script vous les rappelle et attend.

1. **Settings > My Fire TV > About** : placez-vous sur le nom de l'appareil et appuyez **7 fois sur OK**, puis Retour.
2. **Developer options > Developer Mode > Continue** : un **code de 6 caractères** s'affiche.
3. Tapez ce code dans le terminal. Le navigateur s'ouvre : connectez-vous à votre compte développeur et choisissez
   **Allow**. La clé redémarre.
4. **My Fire TV > Developer options > Connection Mode > TCP/IP**, puis **Use standard port 5555 > Continue**. La clé
   redémarre une dernière fois.
5. Appuyez sur Entrée dans le terminal : l'installation se termine seule.

## 4. C'est fini

tivi s'ouvre sur cet écran. Ajoutez votre playlist ici, ou plus confortablement depuis la passerelle :
[mode d'emploi](UTILISATION.md).

![Premier écran de tivi](images/premier-ecran.png)

## Mettre à jour

Dans la passerelle web, ouvrez l'onglet **Mise à jour** puis cliquez sur « Mettre à jour ». L'ordinateur et la Fire TV
doivent être allumés, sur le même réseau. Tivi se ferme un instant, puis se rouvre.

Sans la passerelle, ou depuis une version qui n'a pas cet onglet, comme la 1.0.0, relancez la même commande.

Dans les deux cas, l'app est remplacée sans être désinstallée : playlists, favoris et réglages sont conservés.

## Options

| Option | Effet |
|---|---|
| `--tv 192.168.1.20` | utiliser cette Fire TV sans la chercher |
| `--sans-passerelle` | ne pas installer la passerelle web |
| `--sans-ouvrir` | installer sans interrompre ce que montre la télé |
| `--paquet fichier.vpkg` | installer ce fichier au lieu de la dernière version |
| `--compiler` | compiler l'app, depuis une copie du projet |

Avec la commande en une ligne, elles s'ajoutent ainsi :

```bash
curl -fsSL https://raw.githubusercontent.com/greunder/tivi/main/install.sh | bash -s -- --tv 192.168.1.20
```

## En cas de problème

| Message ou symptôme | Que faire |
|---|---|
| Fire TV introuvable | Même réseau que l'ordinateur, pas un Wi-Fi invité. Vérifiez que **Connection Mode** est sur TCP/IP. L'adresse est dans **Settings > My Fire TV > About > Network** : donnez-la avec `--tv`. |
| **Connection Mode** n'existe pas | Mettez la clé à jour, et vérifiez que **Developer Mode** est sur « Enabled ». |
| Code refusé | Affichez un nouveau code sur la télé et relancez la commande. |
| Plus rien après une réinitialisation de la clé | Elle désactive le mode développeur : reprenez à l'étape 3. |

## Désinstaller

Sur l'accueil de la Fire TV, maintenez OK sur l'icône de tivi, puis supprimez l'app. Sur l'ordinateur, supprimez les
dossiers `~/tivi` et `~/.tivi` ; ce dernier contient vos playlists enregistrées.

Quand vous n'installez plus rien, remettez **Connection Mode** sur USB : en TCP/IP, un ordinateur de votre réseau peut
se connecter à la clé.
