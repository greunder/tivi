# Versions

## 1.2.3 — 27 décembre 2026

- Films et séries : **plus de bandeau d'erreur ni de bouton « Relancer la lecture »** sur la lecture. Un message utile
  passe quelques secondes en haut de l'écran, sans rien à fermer.
- Un film ou un épisode qui ne démarre pas est réessayé quelques fois, puis tivi **revient à sa fiche** et dit pourquoi :
  format illisible, fournisseur qui ne répond pas ou télé sans internet. Si la playlist contient une autre version du même
  film, la fiche la propose. Rien n'est lancé tout seul.
- **Son en DTS et en Dolby TrueHD** : tivi les lit maintenant lui-même dans les films MKV et MP4, comme le Dolby Digital,
  et les convertit en stéréo. Du DTS-HD, seule la partie DTS commune à tous les lecteurs est lue. Le son MP3 est aussi lu dans
  ces films. Les décodeurs ne sont chargés que si un film en a besoin.
- Un son que tivi ne sait pas lire (MP2, par exemple), ou que la télé décode trop lentement, est remplacé par un autre, d'abord
  dans la même langue ; tivi prévient si la langue change. Sans aucun son lisible, l'image est lue et tivi le dit une fois,
  avec l'autre version du film si elle existe. Ces pistes restent visibles, grisées, dans les réglages du son.
- **Films 4K qui s'arrêtaient pour charger** chez les fournisseurs qui interdisent la lecture directe : l'app transmet
  maintenant les blocs du film sans les convertir deux fois, et demande le suivant aussitôt, toujours avec une seule connexion.
- **Noms d'épisodes** : « 3. Titre » au lieu de « Série - S01E03 - Titre », sur deux lignes sous l'image, et en entier dessous.
  Même règle dans le lecteur, les reprises et l'historique. Sans vrai titre : « Épisode 3 ».
- **Sauvegarde** : favoris, historique et reprises sont aussi gardés par la passerelle web de l'ordinateur, sans mot de passe.
  Après une réinstallation et une nouvelle association, Réglages > Passerelle web propose de les récupérer.
- **Diagnostic** : une ligne « Film: » par lecture donne le débit, les pauses, les images perdues et la vitesse du son.
- **Fournisseurs qui interdisent la lecture directe** : un petit relais dans l'app passe maintenant le film à la page en continu,
  au lieu de blocs convertis en texte. Il n'écoute que sur la télé elle-même, à une adresse tirée au hasard pour chaque film,
  n'ouvre qu'une connexion vers le fournisseur et la ferme dès que le film s'arrête. Il ne sert qu'aux adresses `http` ; les
  blocs restent en dernier secours.
- Le bouton « Caster » que le navigateur de la Fire TV ajoutait en haut à gauche des vidéos a disparu.
- **Démarrage des films** : moins de données lues avant la première image, surtout à la reprise. Le diagnostic donne le temps
  de chaque étape.
- **Avertissement avant la lecture** : un cartouche orange sur la fiche prévient quand la Fire TV ne lit pas le son ou l'image
  d'un film ou d'un épisode. « Ne peut pas être lu » : cette télé l'a déjà essayé. « Pourrait ne pas être lu » : le
  fournisseur ou le titre l'annonce. **Voir la version classique** ouvre la fiche d'une autre version, de préférence en HD ;
  s'il y a un doute, tivi propose la liste.
- Pendant la lecture d'un film sans son, **Autres versions** est maintenant en rouge, avec un signe.
- **Films muets chez certains fournisseurs** : quand leur serveur interdit la lecture directe, l'app lit maintenant le film
  elle-même, par petits blocs. Le son Dolby est alors converti comme ailleurs, et le film ne perd plus une dizaine de
  secondes en essais inutiles avant de commencer. Si le lecteur de secours sert quand même, un message prévient quand le
  fournisseur annonce un son qu'il ne lit pas.
- **Réglages > Lecture > Masquer les programmes 4K incompatibles** (éteint au départ) : retire des listes et de la recherche
  les programmes 4K que cette télé a déjà essayé de lire sans succès, jamais sur un simple indice. Favoris et historique
  gardent tout. La liste se consulte, avec « Afficher quand même » pour chacun.
- Pendant la lecture, la **définition réelle de l'image** (« 1920 × 1080 ») s'affiche au-dessus de la barre, à droite, dans
  la couleur du thème.
- Fiche d'un film ou d'une série : **Supprimer de l'historique**, à droite des favoris, avec « Annuler » pendant 8 secondes.
- **Lecteur de secours** de la Fire TV : le panneau plein et le gros bouton ont disparu. Il a la même barre de temps et les
  mêmes touches que le lecteur habituel, avec la durée de saut et la couleur choisies dans les réglages.
- Un film qui ne montre que du noir avec du son n'est plus laissé ainsi : le lecteur suivant est essayé.
- Un film qui n'a jamais avancé ne laisse plus « Reprendre à 0:00 » sur sa fiche.

## 1.2.2 — non publiée, comprise dans la 1.2.3

- **Langue de l'application** : Français (au départ) ou English, dans **Réglages > Langue**. Toute l'interface change
  aussitôt. Les noms envoyés par le fournisseur ne sont pas traduits, et les descriptions TMDB gardent leur propre langue.
- Films et épisodes : quand le bouton de la piste sonore est sélectionné, **VF** et **VOSTFR** apparaissent au-dessus. Haut,
  gauche ou droite, puis OK. Une version que le fichier ne contient pas est grisée. En anglais, seul VOSTFR est proposé.
  Ces raccourcis sont **éteints au départ** : ils s'allument dans **Réglages > Lecture**.
- Films et séries : **plus aucun bouton au milieu de l'écran**. OK affiche les commandes, OK de nouveau met
  en pause, Gauche et Droite avancent ou reculent sans valider, et Bas mène aux réglages de lecture.
- La **couleur d'accent** choisie dans Apparence est de nouveau appliquée dès le lancement.
- Au lancement, la sélection est sur le **premier contenu de l'accueil**, comme dans les autres rubriques.
- Passerelle web : une recherche faite alors que la passerelle est fermée n'empêche plus de la trouver ensuite. La télé ne
  cherche plus que dans les réseaux qui existent chez vous.
- Environ 300 textes restés en anglais sont traduits : serveur domestique, bibliothèque partagée, diagnostic, messages d'erreur.

## 1.2.1 — non publiée, comprise dans la 1.2.2

- Une fiche s'ouvre toujours avec la sélection sur **Regarder** ou **Reprendre**, depuis la recherche comme depuis les
  autres pages. À partir de la deuxième fiche ouverte, elle pouvait sauter sur « Accueil », dans le menu.
- Accueil : **Reprendre un film** et **Reprendre une série** ont chacun leur rangée, avant les chaînes récentes. Une rangée
  vide ne s'affiche pas.
- Films et Séries : première catégorie **Historique**, propre à chaque rubrique, du plus récent au plus ancien, avec les
  titres commencés et terminés. Supprimer un titre dans la page Historique le retire ici aussi.
- Menu de gauche : après OK, la sélection arrive sur le **premier contenu** de la rubrique, en haut de la page. Si la liste
  charge encore, elle attend, sauf si vous avez déjà changé la sélection. Une liste vide la laisse sur sa catégorie.
- Passerelle web : la télé affiche une adresse **seulement si une passerelle y répond**, même avant l'association, et le dit
  clairement si aucune ne répond.
- Première association : tapez sur l'ordinateur le code affiché par la télé. Il change à chaque demande, vaut 5 minutes et
  5 essais, et ne marche que sur l'ordinateur où la passerelle est ouverte.
- Une passerelle absente, une nouvelle adresse ou une erreur ne supprime plus jamais l'association de la télé.
- **À propos** affiche la version et le build de Tivi, puis la version d'IPTVnator sur laquelle il est basé. Jusqu'à la 1.2.0,
  seul le numéro d'IPTVnator y figurait. La page de la passerelle affiche aussi sa version, et se recharge si elle change.
- `install.sh` ne remplace jamais une version par une plus ancienne, et ne réinstalle pas une version déjà présente.

## 1.2.0 — 26 décembre 2026

La mise à jour se fait par-dessus la 1.0.0 : playlists, favoris et réglages sont conservés.

- Accueil simplifié : **Reprendre**, puis **Chaînes récentes**. Le reste (grande bannière, favoris, films, séries, en
  direct) s'active rangée par rangée dans **Réglages > Écran d'accueil**. Tout y est éteint au départ, même après une mise
  à jour.
- Menu de gauche : seul **OK** ouvre une rubrique. Haut et bas la choisissent, droite ramène à la page ouverte, là où
  l'on était.
- Seule la touche **OK** valide. Les flèches déplacent la sélection, dans les catégories, les réglages et le lecteur aussi.
- Une liste dont le contenu change repart tout en haut. En remontant, le haut de la page s'affiche en entier, partout.
- Fiches des films et des séries, guide d'une chaîne : la page s'ouvre en une seule fois, complète. Si le fournisseur est
  lent, un petit indicateur tourne sur le titre choisi, une seconde et demie au plus. Retour annule l'ouverture.
- Lecture coupée : plus de bandeau ni de bouton. Tivi relance seule la chaîne, et un film là où il en était. Au bout d'une
  minute, un petit texte dit que la chaîne est indisponible ; les relances continuent.
- **Historique** : une seule liste, le plus récent en premier. Droite puis OK supprime un titre, avec quelques secondes pour
  annuler ; un bouton en haut vide tout. **Reprendre**, les chaînes récentes et les positions de lecture suivent.
- Réglages : nouvelle rubrique **Playlists**, la première. On y voit ses abonnements et celui en cours. OK sur l'un
  d'eux : l'utiliser, le mettre à jour, le modifier ou le supprimer, avec une confirmation.
- Le nom de l'abonnement, le bouton de mise à jour et l'entrée « Sources » du menu ne sont plus affichés partout.
- Modifier une playlist ne montre plus le mot de passe enregistré ; laissé vide, il est gardé.
- Films et séries : les flèches ne font plus sortir de la grille ni changer de catégorie par accident, même maintenues.
  Droite depuis la catégorie ouverte ramène au titre quitté.
- TV en direct : un seul bouton à droite, **Guide TV**, atteint depuis toutes les chaînes. Gauche ou Retour ramène à la
  même chaîne. Favoris, programmes et replay restent dans le menu d'OK maintenu.
- Lecteur : OK affiche les commandes sans mettre en pause. La pause se fait avec la touche Lecture / Pause, ou avec OK
  sur le bouton pause.
- Passerelle web : la télé affiche l'adresse à ouvrir et, à la demande, un code valable dix minutes pour y entrer depuis
  un téléphone ou un ordinateur. Si l'ordinateur change d'adresse, la télé le retrouve seule, plus vite qu'avant, ou dès
  que vous demandez le code. **La passerelle doit être mise à jour et relancée** pour donner ce code.
- Passerelle web : nouvel onglet **Mise à jour**. Il signale une version plus récente sur GitHub et l'installe sur la
  Fire TV en un clic, sans ligne de commande. La passerelle se met à jour en même temps.
- Passerelle web : l'ouvrir une deuxième fois affiche sa page au lieu de s'arrêter.

## 1.1.0 — non publiée, comprise dans la 1.2.0

- Menu de gauche : gauche y revient depuis toute la page, même en bas.
- Accueil : Retour remonte au début de la page. Les rangées ne sont plus coupées, les logos de chaînes ne sont plus
  étirés en fond d'écran, et les boutons ne passent plus sous la rangée suivante.
- Films et séries : choisir une catégorie mène à son premier titre.
- Démonstration avec des films libres de droits, pour essayer tivi sans playlist.
- Les échanges entre la télé et la passerelle sont chiffrés. **Les télés déjà associées doivent l'être à nouveau.**
- Le code d'association a six chiffres.
- [Politique de confidentialité](CONFIDENTIALITE.md).

## 1.0.0 — 24 décembre 2026

Première version publique.

- TV en direct, films et séries depuis un compte Xtream ou une playlist M3U.
- Guide des programmes et replay des chaînes archivées par le fournisseur.
- Lecteur avec choix de l'audio, des sous-titres, du format de l'image et de la durée des sauts.
- Recherche unique dans les chaînes, les films et les séries.
- Favoris, historique et reprise de lecture.
- Menu en maintenant OK sur une chaîne ou une catégorie.
- Passerelle web : playlists, catégories, chaînes, TMDB et réglages depuis un ordinateur.
- Installation en une commande sur macOS et Linux.
