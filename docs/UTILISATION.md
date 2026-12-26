# Utiliser tivi et sa passerelle

Pas encore installé ? Voyez [l'installation](INSTALLATION.md).

## Ajouter votre abonnement

Deux façons :

- **Depuis la passerelle**, conseillé : vous collez le message de votre fournisseur au lieu de tout taper à la
  télécommande. Voyez [plus bas](#la-passerelle-web).
- **Sur la télé** : dans le menu de gauche, choisissez **+**, puis le type (Xtream, Stalker ou M3U). Remplissez les
  champs et validez par **Enregistrer et se connecter**.

## Le menu

De haut en bas : accueil, TV en direct, films, séries, favoris, historique, recherche, puis sources et réglages.
La recherche porte à la fois sur les chaînes, les films et les séries.

Haut et bas parcourent le menu, **droite** ouvre la rubrique et y entre, **gauche** revient au menu. Sur l'accueil,
**Retour** remonte au début de la page.

Pas encore de playlist ? Dans **Sources**, **Essayer la démonstration** ajoute quelques films libres de droits.

## La télécommande

| Où | Touche | Effet |
|---|---|---|
| Liste des chaînes | OK | regarder |
| Liste des chaînes | **OK maintenu** | favoris, programmes et replay, retirer de la liste |
| Liste des catégories | **OK maintenu** | retirer la catégorie |
| Menus, une chaîne en fond | **Retour deux fois, vite** | revenir au plein écran |
| Guide TV | Gauche | remonter dans les programmes passés |
| Guide TV, programme marqué ↺ | OK | le revoir |
| Film ou épisode | Gauche / Droite | reculer ou avancer |
| Film ou épisode | OK | pause et lecture |
| Film ou épisode | Haut | rejoindre les boutons |

## Pendant un film ou un épisode

Les boutons permettent de choisir la piste audio et vidéo, les sous-titres et leur taille, et le format de l'image, de
reprendre depuis le début ou d'ajouter aux favoris. Votre langue de sous-titres est retenue pour les films suivants.
La lecture reprend là où vous l'aviez laissée, depuis **Reprendre** sur l'accueil.

La longueur des sauts, le thème et la couleur se changent dans **Réglages**.

## Le replay

Il existe pour les comptes Xtream, sur les chaînes que votre fournisseur archive. Ouvrez le guide TV, allez à gauche
jusqu'au programme marqué ↺ et appuyez sur OK. Il démarre en une dizaine de secondes.

## La passerelle web

C'est une page, sur votre ordinateur, pour gérer tivi au clavier. Elle et la télé doivent être sur le même réseau.

### L'ouvrir

L'installation l'ouvre une première fois. Ensuite, sur un Mac, double-cliquez sur `Passerelle tivi.command` dans le
dossier `tivi/passerelle` de votre dossier personnel. Ou, dans un terminal :

```bash
node ~/tivi/passerelle/server.mjs
```

Laissez la fenêtre du terminal ouverte tant que vous l'utilisez.

### Associer la télé, une seule fois

1. Sur la télé : **Réglages > Passerelle web > Associer la passerelle web**.
2. Un code s'affiche sur la télé et une demande apparaît sur la page.
3. Si les deux codes sont identiques, choisissez **Accepter**.

![Code affiché sur la télé](images/code-passerelle.png)

Ce qui est déjà sur la télé arrive dans la page, puis chaque changement passe dans les deux sens. Si la télé ne trouve
pas la passerelle, saisissez l'adresse de l'ordinateur : elle est affichée dans la fenêtre du terminal.

### Les onglets

- **Playlists** : collez le message de votre fournisseur, les champs se remplissent seuls. **Tester**, puis
  **Enregistrer**.
- **Chaînes et catégories** : choisissez TV, films, séries ou chaînes, cochez, puis **Retirer la sélection**. Pour
  aller plus vite, cochez ce que vous voulez garder et choisissez **Ne garder que la sélection**. Tout peut être remis.
- **TMDB** : affiches, résumés et notes. Il faut une clé gratuite, à créer sur
  [themoviedb.org](https://www.themoviedb.org/settings/api).
- **Réglages de la télé** : thème, couleur, sauts, sous-titres.
- **Télés** : les télés associées, et comment en retirer une.

La télé applique les changements en une dizaine de secondes, ou dès que vous quittez le plein écran. Passerelle fermée,
elle garde les derniers réglages reçus.

### Vos données

Vos identifiants restent sur la télé et sur votre ordinateur, dans `~/.tivi/passerelle.json`. La télé
et la passerelle chiffrent leurs échanges. La page ouverte depuis un téléphone, elle, n'est pas chiffrée : ne l'utilisez
pas sur un Wi-Fi public. L'adresse complète de la page contient une clé d'accès, ne la partagez pas. Voyez aussi la
[politique de confidentialité](../CONFIDENTIALITE.md).

## Bon à savoir

- Les images 4K gardent leur format : elles ne peuvent être ni zoomées ni étirées.
- Les sous-titres sous forme d'images et ceux des fichiers MP4 ne s'affichent pas.
- Les sons DTS et TrueHD, et les anciens AVI (DivX, Xvid), ne sont pas lus.
