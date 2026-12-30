# En cas de problème

Commencez toujours par ces deux gestes. Ils n'effacent rien :

1. Redémarrez la télé : **Paramètres > Ma Fire TV > Redémarrer**.
2. Relancez **Installer Tivi** : l'assistant reprend où vous en étiez.

> **Ne coupez pas le mode développeur et ne désinstallez pas Tivi pour « réparer ».** Les deux peuvent effacer vos
> playlists, vos favoris et votre historique.

## Le Mac

| Ce que vous voyez | Que faire |
|---|---|
| Le Mac refuse d'ouvrir « Installer Tivi » | Voyez [Si le Mac refuse de l'ouvrir](INSTALLATION.md#si-le-mac-refuse-de-louvrir). |
| « Ouvrir quand même » n'est pas là | Double-cliquez de nouveau sur **Installer Tivi**, puis retournez dans les réglages : le bouton disparaît après une heure environ. Sur un Mac géré par une entreprise ou une école, il peut être interdit. |
| « Il manque le dossier fichiers » | L'assistant a été déplacé seul. Ouvrez de nouveau le fichier .zip et lancez-le depuis son dossier. |
| Node.js manque | L'assistant ouvre le site. Prenez « macOS Installer (.pkg) », ouvrez-le, puis cliquez sur Continuer jusqu'à la fin. |
| Le téléchargement des outils d'Amazon s'arrête | Vérifiez internet et gardez 8 Go libres. Choisissez ensuite « Réessayer ». |

## Le code et le compte Amazon

| Ce que vous voyez | Que faire |
|---|---|
| Le code est refusé | Il ne marche que 5 minutes. Sur la télé, appuyez sur Retour, puis rouvrez **Mode développeur > Continuer** pour en avoir un autre. |
| « Failed to fetch vendors » | Votre connexion à Amazon n'est plus valable. L'assistant vous déconnecte et vous reconnecte. |
| Le même message revient | La fiche de votre compte développeur n'est pas terminée. Connectez-vous sur [developer.amazon.com](https://developer.amazon.com) et remplissez tout ce qui est demandé. |
| Un message revient avec chaque nouveau code | Un compte développeur peut activer 20 appareils au plus. Sinon, attendez une heure. |
| La télé affiche « Activé » au lieu d'un code | Tout va bien : appuyez sur Entrée dans l'assistant, sans rien taper. |

## La télé est introuvable

1. Vérifiez qu'elle est allumée et sur le **même Wi-Fi** que le Mac. Évitez un Wi-Fi « invité ».
2. Redémarrez-la.
3. Vérifiez **Options pour les développeurs > Mode de connexion** : il faut **TCP/IP**, port **5555**.
4. Donnez son adresse à l'assistant. Elle est dans **Paramètres > Ma Fire TV > À propos > Réseau**.

![Réseau : l'adresse IP de la télé](images/installation/tele-adresse.png)

L'assistant compare cette adresse à celle du Mac et vous dit si les deux appareils sont sur des réseaux différents.

| Ce que vous voyez | Que faire |
|---|---|
| « Options pour les développeurs » n'existe pas | Dans **À propos**, appuyez 7 fois sur OK sur le nom de la télé, puis une fois sur Retour. |
| « Mode de connexion » n'existe pas | Mettez la télé à jour, puis vérifiez que **Mode développeur** est sur « Activé ». |
| Tout est réglé, mais elle ne répond pas | Redémarrez aussi la box internet. L'assistant propose de couper le mode développeur en tout dernier, après vous avoir prévenu. |
| La télé a été réinitialisée | Tivi et ses données ont été effacées. Recommencez l'installation. |

## L'installation

| Ce que vous voyez | Que faire |
|---|---|
| La télé refuse l'installation | Redémarrez-la et vérifiez qu'il lui reste de la place. L'ancienne version reste en place. |
| Un fichier est abîmé | Supprimez le dossier, téléchargez de nouveau le .zip et recommencez. |
| « Une version plus récente » est déjà là | Il n'y a rien à faire. |

## Dans Tivi

| Ce que vous voyez | Que faire |
|---|---|
| Erreur 403, 401 ou 429 | Le fournisseur refuse la connexion. Tivi n'insiste pas, pour ne pas prolonger un blocage. Attendez, puis choisissez **Réessayer** une seule fois. Si cela dure, contactez-le. |
| Tous les écrans de l'abonnement sont utilisés | Fermez l'abonnement sur un autre appareil. |
| Le téléphone n'ouvre pas la page de la télé | Le téléphone doit être sur le même Wi-Fi que la télé, pas en 4G ni sur un Wi-Fi « invité », et Tivi doit rester ouverte sur la télé. Comparez l'adresse avec celle affichée dans Réglages > Passerelle web. |

Les infos de votre abonnement sont dans **Réglages > Playlists**.

![Réglages, Playlists : date de fin et écrans utilisés, avec des noms inventés](images/installation/tivi-playlists.png)

## Demander de l'aide

Ouvrez une [demande sur GitHub](https://github.com/greunder/tivi/issues) avec le modèle de la télé, l'étape et le message
affiché. **N'y mettez jamais** le code de la télé, l'adresse de votre playlist, votre identifiant ou votre mot de passe.
