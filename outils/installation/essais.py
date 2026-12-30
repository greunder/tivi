#!/usr/bin/env python3
"""Essaie l'assistant dans un faux Mac : fausse clé, faux Amazon, faux internet, vrai clavier (pty).

Rien n'est envoyé sur le réseau : « vega », « curl » et la recherche de la télé sont remplacés.
Chaque essai a une durée limite.   python3 essais.py [nom…]
"""
import concurrent.futures, hashlib, os, pathlib, pty, re, select, shutil, signal, subprocess, sys, tempfile, time

ICI = pathlib.Path(__file__).resolve().parent
RACINE = ICI.parent.parent
LIMITE = 60
VEGA = r'''#!/bin/bash
E="$ETAT"; echo "vega $*" >> "$E/journal"
en_ligne() { [ "$(cat "$E/cle" 2>/dev/null)" = "$1" ]; }
case "$*" in
  "exec vda version") ;;
  "exec vda connect "*|"exec vda disconnect "*) ;;
  "device info --device "*) a="${4%:5555}"; en_ligne "$a" && echo '{"os":"vega","architecture":"armv7l"}';;
  "devmode login") [ ! -e "$E/login-refuse" ] || { rm "$E/login-refuse"; echo "Authentication error"; exit 1; }; echo "Login successful!";;
  "devmode logout") ;;
  "devmode enable-device --code "*)
    if [ -s "$E/reponses" ]; then
      r="$(head -1 "$E/reponses")"; sed -i '' 1d "$E/reponses"; echo "$r"; case "$r" in *successfully*) ;; *) exit 1;; esac
    else echo "Using vendor: Demo"; echo "✓ Device enabled successfully"; fi;;
  "exec vpt info "*) lu="$(sed -n 's/^paquet //p' "$4")"; echo "tivi com.example.tivi ${lu:-v1.2.4 b69} 1";;
  "exec vda -s "*"vpm info"*) [ ! -e "$E/version" ] || printf 'version: %s\nbuild number: %s\n' $(cat "$E/version");;
  "device install-app "*)
    if [ -e "$E/refus" ]; then rm "$E/refus"; echo "Error: install failed (storage)"; else
      lu="$(sed -n 's/^paquet v\(.*\) b\(.*\)/\1 \2/p' "$6")"; echo "${lu:-1.2.4 69}" > "$E/version"; fi;;
  "device installed-apps "*) [ ! -e "$E/version" ] || echo com.example.tivi.main;;
esac
'''
NODE = r'''#!/bin/bash
# La recherche sur le réseau (« node - ») ne part jamais : elle répond ce que l'essai a prévu.
if [ "$1" = - ]; then cat >/dev/null; cat "$ETAT/cle" 2>/dev/null; exit 0; fi
exec "$VRAI_NODE" "$@"
'''
CURL = r'''#!/bin/bash
case "$*" in
  *127.0.0.1:4780*) [ -e "$ETAT/passerelle-ouverte" ];;
  *file://*) exec /usr/bin/curl "$@";;
  *github.com/greunder/tivi/releases/*)
    # Les publications inventées par l'essai, aux vraies adresses.
    for a in "$@"; do case "$a" in https://*) u="${a#*/releases/}";; esac; done
    echo "publication $u" >> "$ETAT/journal"
    case "$u" in latest/download/*) u="$(cat "$ETAT/latest" 2>/dev/null)/${u##*/}";; download/*) u="${u#download/}";; *) exit 22;; esac
    [ -f "$ETAT/publications/$u" ] || exit 22
    while [ $# -gt 0 ]; do [ "$1" != -o ] || exec cp "$ETAT/publications/$u" "$2"; shift; done; exit 2;;
  *) echo "curl $*" >> "$ETAT/journal"; [ ! -e "$ETAT/sans-internet" ];;
esac
'''


def age(version, build=None):
    """Ce qui dit l'âge d'une passerelle ; le build manque avant le 69."""
    return f"export const VERSION = '{version}';\n" + (f'export const BUILD = {build};\n' if build else '')


class Essai:
    def __init__(self, nom, paquets=True):
        self.nom = nom
        self.dossier = pathlib.Path(tempfile.mkdtemp(prefix='essai-tivi-'))
        self.maison, self.etat = self.dossier / 'maison', self.dossier / 'etat'
        faux = self.dossier / 'bin'
        for d in (self.maison / 'vega/bin', self.etat, faux):
            d.mkdir(parents=True)
        for chemin, texte in ((self.maison / 'vega/bin/vega', VEGA), (self.maison / 'vega/bin/vda', '#!/bin/bash\n'),
                              (faux / 'node', NODE), (faux / 'curl', CURL),
                              (faux / 'open', '#!/bin/bash\necho "open $*" >> "$ETAT/journal"\n')):
            chemin.write_text(texte)
            chemin.chmod(0o755)
        self.livre = self.dossier / 'Installer Tivi été'  # un espace et un accent, comme chez les gens
        if os.environ.get('LIVRE'):  # le dossier sorti d'un vrai .zip
            shutil.copytree(os.environ['LIVRE'], self.livre)
            paquets = False
        else:
            (self.livre / 'fichiers').mkdir(parents=True)
            shutil.copy(ICI / 'Installer Tivi.command', self.livre)
            shutil.copy(RACINE / 'install.sh', self.livre / 'fichiers')
        if paquets:
            f = self.livre / 'fichiers'
            for n in ('tivi_armv7.vpkg', 'tivi_aarch64.vpkg'):
                (f / n).write_text('faux paquet')
            p = self.dossier / 'passerelle'
            p.mkdir()
            (p / 'server.mjs').write_text('nouvelle')
            (p / 'Passerelle tivi.command').write_text('')
            (p / 'update.mjs').write_text(age('1.2.4', 69))
            subprocess.run(['tar', '-czf', f / 'passerelle.tar.gz', '-C', self.dossier, 'passerelle'], check=True)
            (f / 'SHA256SUMS').write_text(''.join(
                f'{hashlib.sha256((f / n).read_bytes()).hexdigest()}  {n}\n'
                for n in ('tivi_armv7.vpkg', 'tivi_aarch64.vpkg', 'passerelle.tar.gz')))
        self.env = {'HOME': str(self.maison), 'ETAT': str(self.etat), 'VRAI_NODE': shutil.which('node'),
                    'PATH': f'{faux}:/usr/bin:/bin:/usr/sbin:/sbin', 'TERM': 'xterm-256color', 'LANG': 'fr_FR.UTF-8',
                    'TIVI_ATTENTE': '1'}
        self.texte = ''

    def ecrire(self, nom, contenu=''):
        (self.etat / nom).write_text(contenu)

    def lancer(self, suite, avant_fin=None):
        """suite : (question attendue, réponse, geste fait sur la télé avant de répondre)."""
        debut, sortie = time.time(), b''
        pid, fd = pty.fork()
        if pid == 0:
            signal.signal(signal.SIGINT, signal.SIG_DFL)  # lancé en arrière-plan, l'essai ferait ignorer Ctrl + C
            os.execve('/bin/bash', ['bash', str(self.livre / 'Installer Tivi.command')], self.env)
        lu, suite, code = 0, list(suite), None
        try:
            while True:
                if time.time() - debut > LIMITE:
                    raise AssertionError(f'plus de {LIMITE} s ; attendait : {suite[:1]}')
                if select.select([fd], [], [], .2)[0]:
                    try:
                        morceau = os.read(fd, 65536)
                    except OSError:
                        morceau = b''
                    if not morceau:
                        break
                    sortie += morceau
                clair = nettoyer(sortie)
                if suite:
                    m = re.search(suite[0][0], clair[lu:], re.S)
                    if m:
                        _, reponse, *geste = suite.pop(0)
                        lu += m.end()
                        for g in geste:
                            g()
                        os.write(fd, reponse if isinstance(reponse, bytes) else (reponse + '\n').encode())
        finally:
            self.texte = nettoyer(sortie)
            if time.time() - debut > LIMITE:
                os.kill(pid, signal.SIGKILL)
            code = os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])
        assert not suite, f'jamais demandé : {suite[0][0]}'
        return code

    def journal(self):
        f = self.etat / 'journal'
        return f.read_text() if f.exists() else ''


def publier(e, version, build, passerelle=True):
    """Une publication GitHub inventée : le nom des fichiers ne dit jamais leur version."""
    d = e.etat / 'publications' / f'v{version}'; d.mkdir(parents=True)
    noms = ['tivi_armv7.vpkg', 'tivi_aarch64.vpkg']
    for n in noms:
        (d / n).write_text(f'paquet v{version} b{build}\n')
    if passerelle:
        p = e.dossier / f'source-{version}' / 'passerelle'; p.mkdir(parents=True)
        (p / 'server.mjs').write_text(f'passerelle {version}'); (p / 'Passerelle tivi.command').write_text('')
        (p / 'update.mjs').write_text(age(version, build if version == '1.2.4' else None))
        subprocess.run(['tar', '-czf', d / 'passerelle.tar.gz', '-C', p.parent, 'passerelle'], check=True)
        noms.append('passerelle.tar.gz')
    (d / 'SHA256SUMS').write_text(''.join(f'{hashlib.sha256((d / n).read_bytes()).hexdigest()}  {n}\n' for n in noms))


def commande(e, *options, depot=None):
    """« curl … | bash » : le script arrive par l'entrée, sans dossier autour de lui."""
    e.ecrire('cle', CLE); e.ecrire('latest', 'v1.2.0')
    env = {**e.env, **({'TIVI_DEPOT': depot} if depot else {})}
    r = subprocess.run(['/bin/bash', '-s', '--', *options], input=(RACINE / 'install.sh').read_bytes(), env=env, cwd=e.dossier,
                       stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=LIMITE)
    e.texte = nettoyer(r.stdout)
    return r.returncode


def nettoyer(b):
    return re.sub(r'\x1b\[[0-9;]*[A-Za-z]', '', b.decode('utf-8', 'replace')).replace('\r', '').replace('\x04\x08\x08', '')


CLE = '10.77.0.9'
ALLUMEE = 'La télé doit être allumée.*?Entrée\\.'
LIBRE = 'Quand la télé est libre.*?Entrée\\.'
NUMERO = '.*?Tapez le numéro, puis Entrée :'
CODE = 'Tapez ce code.*?:'
FIN = "C'est fini"


def voir(e, *mots, absent=()):
    for m in mots:
        assert m in e.texte, f'manque : {m}'
    for m in absent:
        assert m not in e.texte, f'en trop : {m}'


def sans_danger(e):
    assert not re.search(r'uninstall|reboot|factory', e.journal()), 'commande dangereuse'


def allumer(e):
    return lambda: e.ecrire('cle', CLE)


def activation(e, reponses='', code='ab12cd'):
    if reponses:
        e.ecrire('reponses', reponses)
    return [('compte développeur Amazon' + NUMERO, '1'), ("pour l'ouvrir\\.", ''), ('Fire OS.*?Entrée\\.', ''), (CODE, code)]


def essai_deja_prete(e):
    """La télé répond : trois appuis sur Entrée suffisent, l'ancienne passerelle est gardée."""
    e.ecrire('cle', CLE); e.ecrire('version', '1.2.3 67')
    p = e.maison / 'tivi/passerelle'; p.mkdir(parents=True); (p / 'server.mjs').write_text('ancienne')
    assert e.lancer([(ALLUMEE, ''), (LIBRE, '')]) == 0
    voir(e, 'Télé trouvée', 'Tivi est installée', FIN, "copie de l'ancienne passerelle", absent=('Étape 3',))
    assert (p / 'server.mjs').read_text() == 'nouvelle'
    assert [d for d in (e.maison / 'tivi').iterdir() if 'avant' in d.name and (d / 'server.mjs').read_text() == 'ancienne']
    assert 'devmode' not in e.journal()


def essai_premiere_fois(e):
    """Du début à la fin, avec un code tapé en minuscules."""
    assert e.lancer([(ALLUMEE, ''), ('déjà été installée' + NUMERO, '1'), *activation(e),
                     ('Mode de connexion.*?Entrée\\.', '', allumer(e)), (LIBRE, '')]) == 0
    voir(e, 'La télé est activée', FIN, absent=('peuvent être effacés',))
    assert '--code AB12CD' in e.journal()
    j = e.journal(); assert j.index('devmode login') < j.index('enable-device'), 'la connexion passe avant le code'


def essai_compte_a_creer(e):
    """Sans compte développeur, la page d'Amazon s'ouvre."""
    a = activation(e); a[0] = (a[0][0], '2')
    a[1:1] = [('ouvrir le site\\.', ''), ('compte est prêt.*?Entrée\\.', '')]
    assert e.lancer([(ALLUMEE, ''), ('déjà été installée' + NUMERO, '1'), *a,
                     ('Mode de connexion.*?Entrée\\.', '', allumer(e)), (LIBRE, '')]) == 0
    assert 'open https://developer.amazon.com/dashboard' in e.journal()


def essai_connexion_expiree(e):
    """« Failed to fetch vendors » : déconnexion, reconnexion, et le même code ressert."""
    assert e.lancer([(ALLUMEE, ''), ('déjà été installée' + NUMERO, '1'), *activation(e, 'Failed to fetch vendors\n'),
                     ("Failed to fetch vendors ».*?pour l'ouvrir\\.", ''),
                     ('Mode de connexion.*?Entrée\\.', '', allumer(e)), (LIBRE, '')]) == 0
    assert 'devmode logout' in e.journal() and e.journal().count('--code AB12CD') == 2


def essai_compte_incomplet(e):
    """Si la reconnexion ne suffit pas, l'assistant parle de la fiche du compte et s'arrête."""
    encore = ("Failed to fetch vendors ».*?pour l'ouvrir\\.", '')
    assert e.lancer([(ALLUMEE, ''), ('déjà été installée' + NUMERO, '1'),
                     *activation(e, 'Failed to fetch vendors\n' * 3), encore, encore]) == 1
    voir(e, "fiche du compte n'est pas terminée", "Rien n'est perdu")


def essai_code_refuse(e):
    """Code mal tapé, puis refusé par Amazon, puis bon."""
    assert e.lancer([(ALLUMEE, ''), ('déjà été installée' + NUMERO, '1'), *activation(e, 'Error: Failed to enable device\n', '12'),
                     ('6 lettres ou chiffres.*?' + CODE, 'AAAAAA'), ('refusé ce code.*?nouveau code.*?' + CODE, 'BBB-BBB'),
                     ('Mode de connexion.*?Entrée\\.', '', allumer(e)), (LIBRE, '')]) == 0
    voir(e, '5 minutes', FIN)


def essai_code_toujours_refuse(e):
    encore = ('refusé ce code.*?' + CODE, 'CCCCCC')
    assert e.lancer([(ALLUMEE, ''), ('déjà été installée' + NUMERO, '1'),
                     *activation(e, 'Error: Failed to enable device\n' * 4), encore, encore, encore]) == 1
    voir(e, '20 appareils')


def essai_connexion_refusee(e):
    """« Allow » oublié dans le navigateur."""
    e.ecrire('login-refuse')
    a = activation(e); a.insert(2, ('Allow ».*?Que voulez-vous faire' + NUMERO, '1'))
    assert e.lancer([(ALLUMEE, ''), ('déjà été installée' + NUMERO, '1'), *a,
                     ('Mode de connexion.*?Entrée\\.', '', allumer(e)), (LIBRE, '')]) == 0


def essai_redemarrage_suffit(e):
    """Tivi déjà installée : un simple redémarrage est proposé d'abord, et il suffit."""
    assert e.lancer([(ALLUMEE, ''), ('déjà été installée' + NUMERO, '2'),
                     ("simple redémarrage.*?n'efface rien.*?Entrée\\.", '', allumer(e)), (LIBRE, '')]) == 0
    assert 'devmode' not in e.journal()


def essai_autre_wifi(e):
    """Télé sur un autre Wi-Fi : les deux adresses sont comparées."""
    local = next(l.split()[1] for l in subprocess.run(['ifconfig'], capture_output=True, text=True).stdout.splitlines()
                 if l.strip().startswith('inet ') and not l.split()[1].startswith('127.'))
    bonne = local.rsplit('.', 1)[0] + '.' + ('9' if not local.endswith('.9') else '8')
    e.ecrire('adresse', '')
    assert e.lancer([(ALLUMEE, ''), ('déjà été installée' + NUMERO, '2'), ('simple redémarrage.*?Entrée\\.', ''),
                     ('Tapez cette adresse.*?:', '10.200'), ('adresse complète.*?Tapez cette adresse.*?:', CLE),
                     ('même Wi-Fi.*?Entrée\\.', ''),
                     ('Tapez cette adresse.*?:', bonne, lambda: e.ecrire('cle', bonne)), (LIBRE, '')]) == 0
    voir(e, 'Adresse de la télé : ' + CLE, 'Adresse de ce Mac', 'invité')


def essai_mode_connexion(e):
    """Mode développeur déjà activé : il n'est jamais coupé, seul TCP/IP est réglé."""
    assert e.lancer([(ALLUMEE, ''), ('déjà été installée' + NUMERO, '3'), ('simple redémarrage.*?Entrée\\.', ''),
                     ('Tapez cette adresse.*?:', ''), ('Que lisez-vous' + NUMERO, '1'),
                     ('Ne le coupez pas.*?Mode de connexion.*?Entrée\\.', '', allumer(e)), (LIBRE, '')]) == 0
    assert 'devmode' not in e.journal()


def essai_danger_annonce(e):
    """Dernier recours : l'effacement est annoncé, un simple Entrée n'y mène pas."""
    recours = 'mode développeur est activé.*?Que voulez-vous faire' + NUMERO
    assert e.lancer([(ALLUMEE, ''), ('déjà été installée' + NUMERO, '2'), ('simple redémarrage.*?Entrée\\.', ''),
                     ('Tapez cette adresse.*?:', ''), ('Que lisez-vous' + NUMERO, '1'), ('Mode de connexion.*?Entrée\\.', ''),
                     (recours, '4'), ('peut effacer Tivi de la télé.*?tapez EFFACER.*?:', ''),
                     ('Pas encore trouvée.*?Que voulez-vous faire' + NUMERO, '3')]) == 1
    assert 'devmode' not in e.journal()


def essai_reactivation(e):
    """Mode développeur désactivé sur une télé qui avait Tivi : on prévient avant de le remettre."""
    assert e.lancer([(ALLUMEE, ''), ('déjà été installée' + NUMERO, '2'), ('simple redémarrage.*?Entrée\\.', ''),
                     ('Tapez cette adresse.*?:', ''), ('Que lisez-vous' + NUMERO, '2'),
                     ('peuvent être effacés.*?continuer' + NUMERO, '2')]) == 1
    assert 'devmode' not in e.journal()


def essai_reprise(e):
    """Fenêtre fermée après le code : la fois suivante, le code n'est pas redemandé."""
    assert e.lancer([(ALLUMEE, ''), ('déjà été installée' + NUMERO, '1'), *activation(e),
                     ('Mode de connexion.*?Entrée\\.', b'\x03', lambda: time.sleep(.5))]) != 0
    voir(e, "Rien n'est perdu")
    assert e.lancer([('Bon retour.*?' + ALLUMEE, ''), ('Il reste un réglage.*?Entrée\\.', '', allumer(e)), (LIBRE, '')]) == 0
    assert e.journal().count('enable-device') == 1
    assert 'AB12CD' not in (e.maison / '.tivi-installation/etat').read_text(), 'le code ne doit pas être gardé'


def essai_refus_installation(e):
    """La télé refuse une fois, puis accepte."""
    e.ecrire('cle', CLE); e.ecrire('refus')
    assert e.lancer([(ALLUMEE, ''), (LIBRE, ''), ("refusé l'installation.*?Ne désinstallez pas.*?storage" + NUMERO, '1')]) == 0
    voir(e, FIN)


def essai_fichier_abime(e):
    """Paquet abîmé : rien n'est installé."""
    e.ecrire('cle', CLE); (e.livre / 'fichiers/tivi_armv7.vpkg').write_text('autre')
    assert e.lancer([(ALLUMEE, ''), (LIBRE, ''), ('est abîmé' + NUMERO, '2')]) == 1
    assert 'install-app' not in e.journal()


def essai_tele_eteinte(e):
    """La télé s'éteint avant l'installation, puis revient."""
    e.ecrire('cle', CLE)
    assert e.lancer([(ALLUMEE, ''), (LIBRE, '', lambda: (e.etat / 'cle').unlink()),
                     ('ne répond plus' + NUMERO, '1', allumer(e))]) == 0


def essai_plus_recente(e):
    """Jamais de retour à une version plus ancienne."""
    e.ecrire('cle', CLE); e.ecrire('version', '1.3.0 90')
    assert e.lancer([(ALLUMEE, ''), (LIBRE, '')]) == 0
    voir(e, 'version plus récente', absent=('Tivi est installée',)); assert 'install-app' not in e.journal()


def essai_version_perso(e):
    """La version publique ne remplace jamais une version personnelle sans le dire."""
    e.ecrire('cle', CLE); e.ecrire('version', '1.2.4 1071')
    assert e.lancer([(ALLUMEE, ''), (LIBRE, '')]) == 0
    voir(e, 'version personnelle', 'DTS', absent=('Tivi est installée',)); assert 'install-app' not in e.journal()


OUVRE_ELLE_MEME = "La télé l'ouvre elle-même"
TAG = 'https://github.com/greunder/tivi/releases/download/v1.2.4'


def lire_passerelle(e):
    f = e.maison / 'tivi/passerelle/server.mjs'
    return f.read_text() if f.exists() else None


def essai_commande_latest(e):
    """« latest » est la 1.2.0 : sa passerelle arrive avec elle, et rien ne dit que la télé sert la page."""
    publier(e, '1.2.0', 14); publier(e, '1.2.4', 72)
    assert commande(e) == 0
    voir(e, 'tivi 1.2.0 ne sert pas encore sa page', "Elle s'ouvre", absent=(OUVRE_ELLE_MEME, 'QR code'))
    assert (e.etat / 'version').read_text().split() == ['1.2.0', '14'] and lire_passerelle(e) == 'passerelle 1.2.0'


def essai_commande_latest_avec_passerelle(e):
    """Une passerelle plus ancienne est mise à niveau ; une plus récente est gardée."""
    publier(e, '1.2.0', 14)
    for presente, attendue in (('1.1.0', 'passerelle 1.2.0'), ('1.2.4', 'en place')):
        (e.etat / 'version').unlink(missing_ok=True); shutil.rmtree(e.maison / 'tivi', ignore_errors=True)
        avec_passerelle(e, presente, 72 if presente == '1.2.4' else None); (e.etat / 'version').unlink()
        assert commande(e) == 0
        voir(e, 'tivi 1.2.0 ne sert pas encore sa page', absent=(OUVRE_ELLE_MEME,)); assert lire_passerelle(e) == attendue


def essai_commande_sans_passerelle(e):
    """Refusée ou introuvable : c'est dit, et l'app est installée quand même."""
    publier(e, '1.2.0', 14, passerelle=False)
    assert commande(e) == 0
    voir(e, "n'a pas pu être téléchargée", 'avec la télécommande', absent=(OUVRE_ELLE_MEME, 'QR code')); assert lire_passerelle(e) is None
    (e.etat / 'version').unlink(); assert commande(e, '--sans-passerelle') == 0
    voir(e, "Elle n'est pas installée, comme demandé", absent=(OUVRE_ELLE_MEME, 'QR code')); assert lire_passerelle(e) is None


def essai_commande_tag(e):
    """La commande du README : la 1.2.4 sert sa page, l'ordinateur ne reçoit rien."""
    publier(e, '1.2.0', 14); publier(e, '1.2.4', 72)
    assert commande(e, depot=TAG) == 0
    voir(e, OUVRE_ELLE_MEME, 'QR code', absent=('ne sert pas encore',)); assert lire_passerelle(e) is None
    assert (e.etat / 'version').read_text().split() == ['1.2.4', '72']


def essai_commande_tag_avec_passerelle(e):
    """Une passerelle déjà là est tenue à jour, comme avant."""
    publier(e, '1.2.4', 72); avec_passerelle(e, '1.2.3', 67)
    assert commande(e, depot=TAG) == 0
    voir(e, 'Passerelle dans', absent=('ne sert pas encore',)); assert lire_passerelle(e) == 'passerelle 1.2.4'


def essai_commande_paquet_ancien(e):
    """Un vieux paquet donné à la main, avec les fichiers de la 1.2.4 : la passerelle vient de la version du paquet."""
    publier(e, '1.2.0', 14); publier(e, '1.2.4', 72)
    p = e.dossier / 'tivi 1.2.4.vpkg'; p.write_text('paquet v1.2.0 b14\n')  # le nom ment
    assert commande(e, '--paquet', str(p), depot=TAG) == 0
    voir(e, 'tivi 1.2.0 ne sert pas encore sa page'); assert lire_passerelle(e) == 'passerelle 1.2.0'


def essai_a_jour(e):
    avec_passerelle(e, '1.2.4', 69); e.ecrire('version', '1.2.4 69'); e.ecrire('passerelle-ouverte')
    assert e.lancer([(ALLUMEE, ''), (LIBRE, '')]) == 0
    voir(e, 'était déjà sur la télé', 'encore ouverte'); assert 'install-app' not in e.journal()


def avec_passerelle(e, version, build=None):
    e.ecrire('cle', CLE); e.ecrire('version', '1.2.3 67')
    p = e.maison / 'tivi/passerelle'; p.mkdir(parents=True)
    (p / 'server.mjs').write_text('en place'); (p / 'update.mjs').write_text(age(version, build))
    return p / 'server.mjs'


def essai_passerelle_plus_recente(e):
    """Une passerelle plus récente reste en place, et la télé est quand même mise à jour."""
    f = avec_passerelle(e, '1.2.4', 9999); e.ecrire('passerelle-ouverte')
    assert e.lancer([(ALLUMEE, ''), (LIBRE, '')]) == 0
    voir(e, 'Tivi est installée', "je l'ai gardée", FIN, absent=('encore ouverte', "copie de l'ancienne"))
    assert f.read_text() == 'en place' and '1.2.4 69' in (e.etat / 'version').read_text()


def essai_passerelle_version_suivante(e):
    """1.10.0 est plus récente que 1.2.4, même avec un build plus petit."""
    f = avec_passerelle(e, '1.10.0', 5)
    assert e.lancer([(ALLUMEE, ''), (LIBRE, '')]) == 0
    voir(e, "je l'ai gardée"); assert f.read_text() == 'en place'


def essai_sans_passerelle(e):
    """La télé ouvre la page elle-même : rien n'est ajouté ni ouvert sur le Mac."""
    e.ecrire('cle', CLE); e.ecrire('version', '1.2.3 67')
    assert e.lancer([(ALLUMEE, ''), (LIBRE, '')]) == 0
    voir(e, 'Tivi est installée', 'Scannez le QR code', 'Ce Mac ne sert plus', absent=('Autoriser', 'encore ouverte'))
    assert not (e.maison / 'tivi/passerelle').exists() and 'open ' not in e.journal()


def essai_passerelle_build_68(e):
    """Celle du build 68 ne dit pas son build : elle est remplacée, avec une copie."""
    f = avec_passerelle(e, '1.2.4')
    assert e.lancer([(ALLUMEE, ''), (LIBRE, '')]) == 0
    voir(e, "copie de l'ancienne passerelle", 'Scannez le QR code', absent=("je l'ai gardée", 'Autoriser'))
    assert f.read_text() != 'en place'


def essai_sans_internet(e):
    """Sans paquets dans le dossier, internet est nécessaire : on attend qu'il revienne."""
    e.ecrire('cle', CLE); e.ecrire('sans-internet')
    code = e.lancer([(ALLUMEE, ''), ("pas accès à internet.*?Entrée\\.", '', lambda: (e.etat / 'sans-internet').unlink()),
                     (LIBRE, ''), ('télécharger Tivi' + NUMERO, '2')])
    assert code == 1


def essai_reponses_fausses(e):
    """N'importe quelle touche : l'assistant répète, puis s'arrête sans rien casser."""
    faux = ('Tapez le numéro, puis Entrée :', 'oui')
    assert e.lancer([(ALLUMEE, ''), *[faux] * 8]) == 1
    voir(e, "Je n'ai pas compris")


def essai_fichiers_manquants(e):
    shutil.rmtree(e.livre / 'fichiers')
    assert e.lancer([]) == 1
    voir(e, 'Il manque le dossier')


ESSAIS = {n[6:]: f for n, f in list(globals().items()) if n.startswith('essai_')}


def jouer(nom):
    e, debut = Essai(nom, paquets=nom != 'sans_internet'), time.time()
    try:
        ESSAIS[nom](e)
        sans_danger(e)
        resultat = None
    except AssertionError as erreur:
        resultat = str(erreur) or 'condition fausse'
    if os.environ.get('GARDER'):
        pathlib.Path(os.environ['GARDER'], nom + '.txt').write_text(e.texte)
    shutil.rmtree(e.dossier, ignore_errors=True)
    return nom, resultat, time.time() - debut, e.texte


if __name__ == '__main__':
    noms = sys.argv[1:] or list(ESSAIS)
    with concurrent.futures.ProcessPoolExecutor(8) as groupe:
        resultats = list(groupe.map(jouer, noms))
    for nom, erreur, duree, texte in resultats:
        print(f"{'ÉCHEC' if erreur else 'ok   '} {nom} ({duree:.0f} s) {erreur or ''}")
        if erreur:
            print('    ' + '\n    '.join(texte.splitlines()[-25:]))
    rates = sum(1 for r in resultats if r[1])
    print(f'{len(resultats) - rates}/{len(resultats)}')
    sys.exit(bool(rates))
