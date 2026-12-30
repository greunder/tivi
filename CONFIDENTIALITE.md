# Politique de confidentialité de tivi

Dernière mise à jour : 26 décembre 2026.

**L'auteur de tivi ne reçoit, ne collecte et ne vend aucune donnée.** tivi n'a ni compte, ni serveur, ni publicité, ni
statistiques.

## Ce qui est enregistré, et où

| Donnée | Où |
| --- | --- |
| Adresses de vos playlists et identifiants de vos fournisseurs | Sur la télé |
| Favoris, historique, positions de lecture et réglages | Sur la télé |
| Clé TMDB, si vous en donnez une | Sur la télé |
| Les mêmes playlists, identifiants, clé et réglages, si vous associez la passerelle d'un ordinateur | Aussi sur votre ordinateur, dans `~/.tivi/passerelle.json` |

## Avec qui l'app communique

- **Vos sources** : l'app envoie vos identifiants au fournisseur que vous avez saisi, et à lui seul. Beaucoup de
  fournisseurs n'acceptent que des connexions non chiffrées (HTTP). Choisissez une adresse en HTTPS quand elle existe.
- **Les serveurs d'images et de guide** cités par votre playlist ou votre fournisseur.
- **TMDB** (themoviedb.org), seulement si vous donnez une clé : l'app y cherche les titres de vos films et séries.
- **Votre téléphone**, sur votre réseau local : la télé lui affiche une page de réglages, ouverte avec un code et seulement
  pendant que tivi est à l'écran. Les échanges sont chiffrés, la page elle-même n'est pas en https. Les mots de passe
  enregistrés ne lui sont jamais envoyés.
- **La passerelle d'un ordinateur**, seulement si vous l'associez, sur votre réseau local. Ces échanges sont chiffrés.
- **GitHub** : la passerelle, quand sa page est ouverte, y cherche la dernière version de tivi et la télécharge si vous
  le demandez. Rien de vos playlists ni de vos réglages n'est envoyé.
- **La démonstration**, seulement si vous l'ouvrez : les vidéos viennent de Wikimedia Commons, de Unified Streaming et
  de Mux.

Comme pour toute connexion, ces services voient votre adresse IP et appliquent leurs propres règles.

## Effacer vos données

- Une source : **Réglages > Playlists**, puis **Supprimer**. Ses favoris et son historique partent avec elle.
- Tout : désinstallez tivi depuis les réglages de la Fire TV, et supprimez le dossier `.tivi` de l'ordinateur.

## Enfants

tivi ne s'adresse pas spécialement aux enfants et ne recueille aucune information sur eux.

## Contact

Une question : ouvrez une [demande](https://github.com/greunder/tivi/issues). N'y mettez jamais vos identifiants.

---

# tivi privacy policy

Last updated: 26 December 2026.

**The author of tivi does not receive, collect or sell any data.** tivi has no account, server, advertising or
analytics.

- **Stored on your TV only:** playlist addresses, provider credentials, favourites, history, playback positions,
  settings and, if you enter one, your TMDB key. If you pair the optional web gateway of a computer, playlists, credentials, the key
  and settings are also stored on your own computer, in `~/.tivi/passerelle.json`.
- **Your sources:** the app sends your credentials only to the provider you entered. Many providers accept only
  unencrypted connections (HTTP). Use an HTTPS address when there is one.
- **Pictures and guides:** loaded from the servers named by your playlist or provider.
- **TMDB** (themoviedb.org): contacted only if you enter a key, to look up the titles of your films and series.
- **Your phone,** on your local network: the TV shows it a settings page, opened with a code and only while tivi is on
  screen. The exchanges are encrypted, the page itself has no https. Saved passwords are never sent to it.
- **The web gateway of a computer:** contacted only if you pair it, on your local network. These exchanges are encrypted.
- **GitHub:** while its page is open, the web gateway checks there for the latest version of tivi, and downloads it if
  you ask. Nothing about your playlists or settings is sent.
- **The demonstration:** if you open it, videos come from Wikimedia Commons, Unified Streaming and Mux.
- As with any connection, these services see your IP address and apply their own rules.
- **Deleting your data:** remove a source under **Réglages > Playlists**, or uninstall tivi from the Fire TV settings and delete the
  `.tivi` folder on your computer.
- tivi is not directed at children and collects no information about them.
- **Contact:** open an [issue](https://github.com/greunder/tivi/issues). Never include your credentials.
