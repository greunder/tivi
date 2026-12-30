// Une box associée à la passerelle d'un ordinateur passe à la version qui sert sa propre page : tout est repris une fois, rien n'est effacé.
//   TELE=4794 node outils/essais-android/reprise.mjs AVANT.apk APRES.apk     (passerelle à part, données inventées)
import {adb, ouvre, page, wait} from './pil.mjs'; import {pilote} from '../essais/pilote.mjs';
import {execFileSync, spawn} from 'node:child_process'; import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs'; import {networkInterfaces, tmpdir} from 'node:os'; import {fileURLToPath} from 'node:url';
const [avant, apres] = process.argv.slice(2), D = mkdtempSync(tmpdir() + '/reprise-'), PORT = '4790', {TELE} = process.env;
// L'émulateur est coupé de la maison : l'adresse de cet ordinateur, port 4780, y mène à la passerelle de l'essai, jamais à une vraie.
for (const ip of ['10.0.2.2', ...Object.values(networkInterfaces()).flat().filter(i => i.family === 'IPv4' && !i.internal).map(i => i.address)]) adb('shell', `iptables -t nat -I OUTPUT -d ${ip} -p tcp --dport 4780 -j DNAT --to-destination 10.0.2.2:${PORT}`);
adb('shell', 'iptables -I OUTPUT -d 192.168.0.0/16 -j REJECT'); // échoue sans « adb root » : l'essai s'arrête alors ici
const pose = f => execFileSync('adb', ['-s', 'emulator-5580', 'install', '-r', '-d', f], {timeout: 90000, stdio: 'ignore'});
writeFileSync(D + '/p.json', JSON.stringify({key: 'cle-du-mac', revision: 87, settings: {sources: [{id: 'cachee-0001', name: 'Playlist-Cachée', provider: 'xtream', url: 'http://cachee.test:80', username: 'u', password: 'p'}], activeId: '', tmdb: {enabled: false, apiKey: '', language: 'fr'}, preferences: {}}, tvs: [], phones: []}));
let g; const mac = async on => { if (on) { g = spawn('node', [fileURLToPath(new URL('../../passerelle/server.mjs', import.meta.url))], {env: {...process.env, PORT, TIVI_DATA: D + '/p.json', NO_OPEN: '1'}, stdio: 'ignore'}); await wait(900); } else g.kill(); }; process.on('exit', () => g?.kill()); await mac(true);
await fetch('http://127.0.0.1:4801/ctl?lent=0&img=0&epg=0&mode=ok&film=film.mp4');
try { adb('uninstall', 'io.tivi.androidtv'); } catch {} pose(avant); adb('reverse', 'tcp:4801', 'tcp:4801'); ouvre(); await wait(2500); let p = await page(); const {ok, bilan} = p;
await p.until(`document.querySelector('[name=url]')`); await p.add('demo'); await p.until(`document.querySelector('[data-focus=hero]')||document.activeElement?.dataset.focus==='home:live'`); await wait(1200);
const aller = async s => { await p.until(`!!document.querySelector('[data-focus="nav:settings"]')`); await p.go('nav:settings'); await p.key('OK'); await p.until(`!!document.querySelector('.settings-screen')`); await wait(500); await p.go(`settings:${s}`); await p.key('OK'); await wait(500); };
const texte = () => p.js(`document.querySelector('#settings-panel-companion').innerText`), listes = () => p.js(`[...document.querySelectorAll('.playlist-row')].map(e=>e.innerText).join('\\n')`);
const relance = async () => { ouvre(); await wait(2500); p = Object.assign(await page(), {ok, bilan}); await p.until(`!!document.querySelector('nav')`, 20000); };
await aller('companion'); await p.until(`!!document.querySelector('.companion-new')`, 30000); await wait(400); const code = (await texte()).match(/\d{3} \d{3}/)[0].replace(' ', '');
const t = await pilote(0, `http://203.0.113.9:${PORT}/#code=${code}`, [390, 844]); await t.until(`/Démo Salon/.test(document.body.innerText)`, 20000); await p.until(`!!document.querySelector('.companion-open:not(.companion-new)')`, 15000); p.ok(true, 'avant : associée à l’ordinateur par un téléphone non reconnu, donc à part');
const agit = (n, c) => t.js(`api(${JSON.stringify(n)}, ${JSON.stringify(c)}).then(s => {state = s; return true})`);
await agit('source', {source: {name: 'Ajoutée-avant', url: 'http://127.0.0.1:4801', username: 'demo2', password: 'demo'}}); await wait(12000);
// Changé sur l'ordinateur alors que Tivi est fermé : la reprise doit l'apporter aussi.
p.close(); adb('shell', 'am', 'force-stop', 'io.tivi.androidtv'); await agit('source', {source: {name: 'Ajoutée-après', url: 'http://127.0.0.1:4801', username: 'demo3', password: 'demo'}});
const garde = () => { const s = JSON.parse(readFileSync(D + '/p.json')); return JSON.stringify([s.settings, s.revision, Object.values(s.apart).map(a => [a.settings, a.tvs, a.phones])]); }; const fichier = garde();
pose(apres); await relance(); await wait(4000); await aller('playlists'); await wait(800); let l = await listes();
p.ok(['Démo Salon', 'Ajoutée-avant', 'Ajoutée-après'].every(n => l.includes(n)) && !/Cachée/.test(l), 'mise à jour : les trois playlists de la box sont là, y compris le dernier changement');
p.ok(garde() === fichier, 'ordinateur : rien d’effacé ni de changé'); await mac(false);
await p.go('settings:companion'); await p.key('OK'); await p.until(`!!document.querySelector('.companion-page-code')`, 15000); p.ok(!/Synchronis|ordinateur ne répond/.test(await texte()) && /http:\/\/10\./.test(await texte()), 'ordinateur éteint : la télé montre sa propre adresse et son code'); if (process.env.CAPTURES) p.shot(`${process.env.CAPTURES}/tv-reprise.png`);
// La passerelle d'un ordinateur reste possible, et une fois choisie elle n'est plus quittée.
await mac(true); await p.go('companion:computer'); await p.key('OK'); await p.until(`!!document.querySelector('.companion-new')`, 40000); await wait(500); const c2 = await p.js(`document.querySelector('.companion-new .companion-page-code').innerText.replace(/\\D/g,'')`);
await t.js(`localStorage.clear();sessionStorage.clear();0`); await t.send('Page.navigate', {url: 'about:blank'}); await t.send('Page.navigate', {url: `http://203.0.113.9:${PORT}/#code=${c2}`}); await p.until(`/Synchronisé à/.test(document.querySelector('#settings-panel-companion').innerText)`, 30000); p.ok(true, 'au choix : la passerelle de l’ordinateur s’associe encore');
p.close(); adb('shell', 'am', 'force-stop', 'io.tivi.androidtv'); await relance(); await wait(3000); await aller('companion'); await p.until(`/Synchronisé à/.test(document.querySelector('#settings-panel-companion').innerText)`, 25000); p.ok(/http:\/\/10\./.test(await texte()), 'rouverte : les deux restent disponibles'); await aller('playlists').catch(() => 0); l = await listes(); p.ok(['Démo Salon', 'Ajoutée-avant', 'Ajoutée-après'].every(n => l.includes(n)), 'aucune playlist perdue');
t.close(); p.bilan();
