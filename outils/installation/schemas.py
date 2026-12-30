#!/usr/bin/env python3
"""Dessine les schémas du guide (docs/images/installation) avec Google Chrome. Aucune vraie capture de télé."""
import html, pathlib, subprocess, sys, tempfile, time

SORTIE = pathlib.Path(__file__).resolve().parents[2] / 'docs/images/installation'
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
STYLE = '''
*{box-sizing:border-box;margin:0}section{position:relative;width:960px;height:540px;overflow:hidden}body{font:22px/1.4 -apple-system,Helvetica,Arial;background:#eceaf2;color:#1b1a22}
.tele{position:absolute;inset:24px 24px 62px;background:#14161c;color:#f3f2f7;border:10px solid #000;border-radius:14px;padding:26px 34px}
.tele small{color:#a9acba;font-size:18px}h1{font-size:28px;margin:2px 0 16px}
.l{display:flex;justify-content:space-between;gap:20px;padding:10px 18px;border-radius:8px;margin-bottom:6px;background:#20232c}
.l b{font-weight:600}.l span{color:#b9bcc9}.choix{background:#fff;color:#14161c;outline:5px solid #b48cff}.choix span{color:#4a4c58}
.pied{position:absolute;left:24px;right:24px;bottom:16px;font-size:18px;color:#4b4958;text-align:center}
.geste{position:absolute;right:34px;bottom:22px;background:#b48cff;color:#17121f;font-weight:700;padding:10px 20px;border-radius:99px}
.code{font:700 92px/1.2 ui-monospace,Menlo;letter-spacing:.12em;text-align:center;margin:34px 0 12px}
.mac{position:absolute;inset:24px 24px 62px;display:grid;place-items:center;background:#cfcbe0;border-radius:14px}
.boite{width:560px;background:#fbfafc;border-radius:16px;padding:30px;box-shadow:0 14px 40px #0004;text-align:center}
.boite p{margin:10px 0 22px;font-size:20px}.bt{display:block;padding:11px;border-radius:9px;background:#e2e0e8;margin-top:10px}.oui{outline:5px solid #8a55ee;font-weight:700}
.regl{width:820px;background:#fbfafc;border-radius:16px;display:flex;overflow:hidden;box-shadow:0 14px 40px #0004;height:380px}
.regl nav{width:280px;background:#ebe9f0;padding:22px 14px;font-size:19px}.regl nav div{padding:8px 12px;border-radius:8px}.regl nav .ici{background:#8a55ee;color:#fff}
.regl main{flex:1;padding:26px;font-size:19px}.regl h2{font-size:23px;margin-bottom:12px}.carte{background:#efedf4;border-radius:10px;padding:16px;margin-top:14px}
.carte .bt{display:inline-block;background:#fff;margin-top:12px;padding:8px 16px}
.term{position:absolute;inset:0;background:#17161d;color:#eceaf2;padding:20px 30px;font:17px/1.36 Menlo,monospace;white-space:pre}.term i{font-style:normal;color:#c79bff;font-weight:700}.term u{text-decoration:none;color:#6fd08c}
'''
NOTE = 'Schéma. Votre écran peut être un peu différent.'


def tele(chemin, titre, lignes, geste=''):
    corps = ''.join(f'<div class="l {"choix" if c else ""}"><b>{a}</b><span>{b}</span></div>' for a, b, c in lignes)
    return (f'<div class="tele"><small>{chemin}</small><h1>{titre}</h1>{corps}'
            f'{f"<div class=geste>{geste}</div>" if geste else ""}</div><div class="pied">{NOTE}</div>')


PF = 'Paramètres &gt; Ma Fire TV'
SCHEMAS = {
    'tele-a-propos': tele(PF, 'À propos (About)', [
        ('Fire TV Stick 4K Select', 'le nom de votre télé', 1), ('Réseau (Network)', '', 0),
        ('Rechercher des mises à jour', '', 0)], 'OK × 7, puis Retour'),
    'tele-options': tele(PF + ' &gt; Options pour les développeurs', 'Options pour les développeurs (Developer options)', [
        ('Mode développeur (Developer Mode)', 'Désactivé', 1), ('Mode de connexion (Connection Mode)', 'USB', 0)],
        'OK, puis Continuer'),
    'tele-code': '<div class="tele"><small>Mode développeur</small><h1>Votre code</h1><div class="code">AB12CD</div>'
                 '<p style="text-align:center;color:#b9bcc9">Il ne marche que 5 minutes.</p></div>'
                 f'<div class="pied">{NOTE} Le code est un exemple.</div>',
    'tele-connexion': tele(PF + ' &gt; Options pour les développeurs', 'Mode de connexion (Connection Mode)', [
        ('USB', '', 0), ('TCP/IP', 'port standard 5555', 1)], 'OK, puis Continuer'),
    'tele-adresse': tele(PF + ' &gt; À propos', 'Réseau (Network)', [
        ('Nom du réseau Wi-Fi', 'le même que sur le Mac', 0), ('Adresse IP (IP Address)', '192.168.1.20', 1)]),
    'mac-bloque': '<div class="mac"><div class="boite"><b>« Installer Tivi » n’a pas été ouvert</b>'
                  '<p>macOS ne connaît pas l’auteur de ce fichier.</p><span class="bt oui">Terminé</span>'
                  f'<span class="bt">Placer dans la corbeille</span></div></div><div class="pied">{NOTE}</div>',
    'tel-code': '<div class="mac"><div class="boite" style="width:400px;border:10px solid #1b1a22;border-radius:38px;padding:34px 26px">'
                '<b>Entrez le code affiché sur la télé</b><div class="code" style="font-size:52px;margin:22px 0;border:2px solid #cdc8dc;border-radius:10px">248613</div>'
                '<span class="bt oui">Ouvrir</span></div></div>'
                f'<div class="pied">{NOTE} Le code est un exemple.</div>',
    'mac-ouvrir': '<div class="mac"><div class="regl"><nav><div>Général</div><div>Accessibilité</div>'
                  '<div class="ici">Confidentialité et sécurité</div></nav><main><h2>Sécurité</h2>'
                  'Tout en bas de la page.<div class="carte">« Installer Tivi » a été bloqué.<br>'
                  f'<span class="bt oui">Ouvrir quand même</span></div></main></div></div><div class="pied">{NOTE}</div>',
}


def assistant(texte):
    """L'écran de l'assistant, d'après une vraie sortie des essais (GARDER=dossier essais.py premiere_fois)."""
    debut, fin = texte.index('━━ Étape 3'), texte.index('  Avez-vous un compte')
    t = html.escape('  Installer Tivi sur votre Fire TV\n\n' + texte[debut:fin].rstrip())
    return '<div class="term">' + '\n'.join(
        f'<i>{l}</i>' if '━━' in l or 'Installer Tivi sur' in l else l.replace('✓', '<u>✓</u>') for l in t.split('\n')) + '</div>'


def dessiner(schemas):
    """Une seule page, une seule photo, puis un fichier par schéma."""
    corps = ''.join(f'<section>{c}</section>' for c in schemas.values())
    with tempfile.TemporaryDirectory() as d:
        page, photo = pathlib.Path(d, 'p.html'), pathlib.Path(d, 'photo.png')
        page.write_text(f'<!doctype html><meta charset=utf-8><style>{STYLE}</style><body>{corps}')
        chrome = subprocess.Popen([CHROME, '--headless=new', f'--user-data-dir={d}/c', '--no-first-run', '--hide-scrollbars',
                                   '--disable-background-networking', '--force-device-scale-factor=1.5',
                                   f'--window-size=960,{540 * len(schemas)}', f'--screenshot={photo}', page.as_uri()],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        # Chrome écrit la photo puis tarde parfois à se fermer.
        fin = time.time() + 40
        while time.time() < fin and not (photo.exists() and photo.stat().st_size):
            time.sleep(.3)
        time.sleep(1)
        chrome.terminate()
        chrome.wait(10)
        for n, nom in enumerate(schemas):
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', photo, '-vf', f'crop=1440:810:0:{810 * n}', '-frames:v', '1',
                            SORTIE / f'{nom}.png'], check=True, stdin=subprocess.DEVNULL)


if __name__ == '__main__':
    SORTIE.mkdir(parents=True, exist_ok=True)
    if len(sys.argv) > 1:
        SCHEMAS['assistant'] = assistant(pathlib.Path(sys.argv[1]).read_text())
    dessiner(SCHEMAS)
