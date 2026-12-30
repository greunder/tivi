// Écran « Passerelle web » : passerelle fermée puis ouverte, refus sur l'ordinateur, écran quitté. Même réseau isolé que tel.mjs.
import {adb, ouvre, page, wait} from './pil.mjs';
import {spawn} from 'node:child_process'; import {chmodSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs'; import {tmpdir} from 'node:os'; import {fileURLToPath} from 'node:url';
const D = mkdtempSync(tmpdir() + '/ferme-'), PORT = '4790', U = `http://127.0.0.1:${PORT}`;
await fetch('http://127.0.0.1:4801/ctl?lent=0&img=0&epg=0&mode=ok&film=film.mp4'); adb('reverse', 'tcp:4801', 'tcp:4801');
adb('shell', 'pm', 'clear', 'io.tivi.androidtv'); ouvre(); await wait(2500); const p = await page(); await p.until(`document.querySelector('[name=url]')`); await p.add('demo'); await p.until(`document.querySelector('[data-focus=hero]')||document.activeElement?.dataset.focus==='home:live'`); await wait(1200);
await p.until(`!!document.querySelector('[data-focus="nav:settings"]')`); await p.go('nav:settings'); await p.key('OK'); await p.until(`!!document.querySelector('.settings-screen')`); await wait(500); await p.go('settings:companion'); await p.key('OK');
const texte = () => p.js(`document.querySelector('#settings-panel-companion').innerText`);
await p.until(`/Aucune passerelle ne répond/.test(document.querySelector('#settings-panel-companion')?.innerText)`, 20000); p.ok(true, 'fermée : dit quoi ouvrir');
const g = spawn('node', [fileURLToPath(new URL('../../passerelle/server.mjs', import.meta.url))], {env: {...process.env, PORT, TIVI_DATA: D + '/p.json', NO_OPEN: '1'}, stdio: 'ignore'}); process.on('exit', () => g.kill());
const t0 = Date.now(); await p.until(`!!document.querySelector('.companion-new')`, 40000); p.ok(true, `ouverte ensuite : trouvée seule en ${Math.round((Date.now() - t0) / 1000)} s`);
const cle = JSON.parse(readFileSync(D + '/p.json')).key, api = (n, c = {}) => fetch(`${U}/api/${n}`, {method: 'POST', headers: {'x-key': cle, 'content-type': 'application/json'}, body: JSON.stringify(c)}).then(r => r.json());
let [r] = (await api('state')).requests; p.ok((await texte()).replace(/\s/g, '').includes(r.code), 'même code sur la page de l’ordinateur');
await api('pair', {id: r.id, accept: false}); await p.until(`!document.querySelector('.companion-new')`, 6000); await wait(2500); p.ok(!(await api('state')).requests.length, 'refus : la télé ne redemande pas seule'); console.log('    ', (await texte()).split('\n').filter(Boolean).slice(2).join(' | ').slice(0, 260));
await p.go('companion:look'); await p.key('OK'); await p.until(`!!document.querySelector('.companion-new')`, 15000); p.ok(true, '« Nouveau code » en montre un autre'); await p.key('Down', 3); console.log('     bas :', await p.focus());
await p.go('settings:playlists'); await p.key('OK'); await wait(1500); p.ok(!(await api('state')).requests.length, 'écran quitté : la demande est retirée');
await p.go('settings:companion'); await p.key('OK'); await p.until(`!!document.querySelector('.companion-new')`, 15000); [r] = (await api('state')).requests; await api('pair', {id: r.id, accept: true}); await p.until(`!!document.querySelector('.companion-open:not(.companion-new)')`, 15000); p.ok(true, 'accepté : associée');
await p.go('settings:playlists'); await p.key('OK'); await wait(700); p.ok(/Démo Salon/.test(await p.js(`document.querySelector('.playlist-row')?.innerText`)), 'playlist inventée visible sur la télé'); p.bilan();
