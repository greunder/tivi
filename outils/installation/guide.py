#!/usr/bin/env python3
"""Réunit le guide et la page « En cas de problème » dans un PDF.   guide.py SORTIE.pdf   (demande « pip install markdown »)"""
import pathlib, re, subprocess, sys, tempfile, time
import markdown

DOCS = pathlib.Path(__file__).resolve().parents[2] / 'docs'
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
WEB = 'https://github.com/greunder/tivi/blob/main/'
STYLE = '''@page{size:A4;margin:17mm 16mm}body{font:12.5pt/1.5 -apple-system,Helvetica,Arial;color:#1b1a22}h1{font-size:25pt;line-height:1.2}
h2{font-size:17pt;margin-top:1.5em}h3{font-size:13.5pt}h1,h2,h3{break-after:avoid;color:#4a2a8f}img{display:block;max-width:88%;margin:8px auto;border-radius:6px;break-inside:avoid}
p:has(+p>img:only-child){break-after:avoid}p,li,tr,blockquote{break-inside:avoid}table{border-collapse:collapse;width:100%}td,th{border:1px solid #cdc8dc;padding:7px 9px;text-align:left;vertical-align:top}
th{background:#efebf8}td:first-child{width:36%}blockquote{margin:12px 0;padding:8px 16px;background:#fff3d6;border-left:5px solid #d99a00}code{font:10.5pt Menlo;background:#f2f0f6;padding:1px 4px}
pre{white-space:pre-wrap;background:#f2f0f6;padding:10px;border-radius:6px}pre code{padding:0;font-size:9pt}.page{break-before:page}a{color:#4a2a8f}'''


def page(nom):
    t = (DOCS / nom).read_text()
    t = t.replace('](EN-CAS-DE-PROBLEME.md)', '](#aide)').replace('](INSTALLATION.md#', '](#')
    t = re.sub(r'\]\((?:\.\./)([A-Z]+\.md)\)', rf']({WEB}\1)', t).replace('](UTILISATION.md)', f']({WEB}docs/UTILISATION.md)')
    t = t.replace('« ', '«\u00a0').replace(' »', '\u00a0»')
    # Un bloc de code dans une liste : cette bibliothèque écrirait « text » devant l'adresse.
    t = re.sub(r'\n+ +```\w*\n +(.+)\n +```', r'<br>`\1`', t)
    return markdown.markdown(t, extensions=['tables', 'fenced_code', 'sane_lists'])


corps = f'{page("INSTALLATION.md")}<div class="page" id="aide">{page("EN-CAS-DE-PROBLEME.md")}</div>'
corps = re.sub(r'<h3>(Si le Mac refuse[^<]*)</h3>', r'<h3 id="si-le-mac-refuse-de-louvrir">\1</h3>', corps)
sortie = pathlib.Path(sys.argv[1]).resolve()
sortie.unlink(missing_ok=True)
with tempfile.TemporaryDirectory() as d:
    f = pathlib.Path(d, 'guide.html')
    f.write_text(f'<!doctype html><html lang=fr><meta charset=utf-8><title>Installer Tivi pas à pas</title>'
                 f'<style>{STYLE}</style><body>{corps}'.replace('src="images/', f'src="{DOCS.as_uri()}/images/'))
    chrome = subprocess.Popen([CHROME, '--headless=new', f'--user-data-dir={d}/c', '--no-first-run', '--no-pdf-header-footer',
                               '--disable-background-networking', f'--print-to-pdf={sortie}', f.as_uri()],
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    fin = time.time() + 120
    while time.time() < fin and not (sortie.exists() and sortie.read_bytes().rstrip().endswith(b'%%EOF')):
        time.sleep(.3)
    chrome.terminate()
    chrome.wait(10)
sys.exit(not sortie.exists())
