// Le code de la télé, tapé ou scanné sur un téléphone, sans ordinateur : app Android sur émulateur, vraie passerelle à part.
//   node sans-pc.mjs inconnu|autorise [apk de départ] [apk à installer par-dessus]
import {adb, ouvre, page, wait} from './pil.mjs'; import {pilote} from '../essais/pilote.mjs';
import {execFileSync, spawn} from 'node:child_process'; import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs'; import {tmpdir} from 'node:os'; import {fileURLToPath} from 'node:url';
const [quoi, avant, apres] = process.argv.slice(2), D = mkdtempSync(tmpdir() + '/sans-pc-'), PORT = '4790', AUTRE = '203.0.113.9';
const pose = f => execFileSync('adb', ['-s', process.env.APPAREIL ?? 'emulator-5580', 'install', '-r', '-d', f], {timeout: 90000});
const secret = {id: 'cachee-0001', name: 'Playlist-Cachée', provider: 'xtream', url: 'http://cachee.test:80', username: 'u', password: 'p'};
writeFileSync(D + '/p.json', JSON.stringify({key: 'cle-du-mac', revision: 87, settings: {sources: [secret], activeId: '', tmdb: {enabled: false, apiKey: '', language: 'fr'}, preferences: {}}, tvs: [], phones: []}));
const g = spawn('node', [fileURLToPath(new URL('../../passerelle/server.mjs', import.meta.url))], {env: {...process.env, PORT, TIVI_DATA: D + '/p.json', NO_OPEN: '1'}, stdio: 'ignore'}); process.on('exit', () => g.kill()); await wait(900);
const mac = (n, c = {}) => fetch(`http://127.0.0.1:${PORT}/api/${n}`, {method: 'POST', headers: {'x-key': 'cle-du-mac', 'content-type': 'application/json'}, body: JSON.stringify(c)}).then(r => r.json());
await fetch('http://127.0.0.1:4801/ctl?lent=0&img=0&epg=0&mode=ok&film=film.mp4');
if (avant) pose(avant);
adb('reverse', 'tcp:4801', 'tcp:4801'); adb('shell', 'pm', 'clear', 'io.tivi.androidtv'); ouvre(); await wait(2500); let p = await page(); await p.until(`document.querySelector('[name=url]')`); await p.add('demo'); await p.until(`document.querySelector('[data-focus=hero]')||document.activeElement?.dataset.focus==='home:live'`); await wait(1200);
const reglages = async () => { await p.until(`!!document.querySelector('[data-focus="nav:settings"]')`); await p.go('nav:settings'); await p.key('OK'); await p.until(`!!document.querySelector('.settings-screen')`); await wait(500); await p.go('settings:companion'); await p.key('OK'); await wait(500); };
const texte = () => p.js(`document.querySelector('#settings-panel-companion').innerText`), corps = t => t.js(`document.body.innerText`);
await reglages(); await p.until(`!!document.querySelector('.companion-new')`, 30000); await wait(400);
const montre = await texte(), code = montre.match(/\d{3} \d{3}/)[0].replace(' ', '');
if (!avant) p.ok(!/ordinateur, cliquez|Autoriser/.test(montre) && /http:\/\/192\.168\.68\.68:4780/.test(montre), 'télé : adresse, QR et code, sans parler de l’ordinateur'); p.shot(`tele-${quoi}.png`);
const iphone = url => pilote(0, url, [390, 844], async ({send}) => { await send('Emulation.setUserAgentOverride', {userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Version/19.0 Mobile/15E148 Safari/604.1'}); });
const tape = (t, c) => t.js(`(()=>{const e=document.querySelector('input.code');e.value='${c}';e.form.requestSubmit()})()`);
const t = await iphone(`http://${AUTRE}:${PORT}/`); await t.until(`!!document.querySelector('input.code')`);
if (quoi === 'autorise') {
  await tape(t, (await mac('phone/invite')).code); await t.until(`/Playlist-Cachée/.test(document.body.innerText)`); p.ok(true, 'téléphone déjà autorisé : ses playlists sont là');
  await t.send('Page.navigate', {url: 'about:blank'}); await t.send('Page.navigate', {url: `http://${AUTRE}:${PORT}/#code=${code}`}); await t.until(`/Ce code est-il sur votre télé/.test(document.body.innerText)`); await t.shot('tel-comparer.png');
  p.ok((await corps(t)).replace(/\s/g, '').includes(code), 'QR code : le téléphone demande si c’est bien ce code'); await t.js(`[...document.querySelectorAll('button')].find(b=>/Oui/.test(b.textContent)).click()`);
  await t.until(`/Démo Salon/.test(document.body.innerText)&&/Playlist-Cachée/.test(document.body.innerText)`, 20000); p.ok(true, 'la télé qui avait perdu son association retrouve tout, sans rien perdre');
} else {
  await tape(t, '000000'); await wait(700); p.ok(/pas valable/.test(await corps(t)), 'code faux : refusé, dit simplement');
  const t0 = Date.now(); await tape(t, code); await t.until(`/Mes playlists/.test(document.body.innerText)`, 8000); p.ok(true, `code tapé : la page s’ouvre en ${Date.now() - t0} ms`);
  await t.until(`/Démo Salon/.test(document.body.innerText)`, 20000); p.ok(true, 'téléphone : la playlist de la télé arrive');
  const tout = await corps(t) + await t.js(`JSON.stringify(state)`); p.ok(!/Cach|cachee/.test(tout) && !/ordinateur/i.test(await corps(t)), 'rien sur les playlists déjà enregistrées, ni sur l’ordinateur'); await t.shot('tel-ouvert.png');
}
await p.until(`!!document.querySelector('.companion-open:not(.companion-new)')`, 15000); p.ok(true, 'télé : associée');
const cle = await t.js(`key`), agit = (n, c) => t.js(`api(${JSON.stringify(n)}, ${JSON.stringify(c)}).then(() => true)`);
await agit('source', {source: {name: 'Inventée', url: 'http://127.0.0.1:4801', username: 'demo2', password: 'demo'}});
await p.go('settings:playlists'); await p.key('OK'); await p.until(`/Inventée/.test(document.querySelector('.settings-screen').innerText)`, 30000); p.ok(true, 'playlist ajoutée sur le téléphone : arrivée sur la télé');
if (quoi === 'autorise') p.ok(/Playlist-Cachée/.test(await p.js(`document.querySelector('.settings-screen').innerText`)), 'télé : les playlists enregistrées sont revenues');
if (apres) { p.close(); pose(apres); ouvre(); await wait(2500); p = Object.assign(await page(), {ok: p.ok, bilan: p.bilan}); await p.until(`!!document.querySelector('nav')`, 20000); await wait(1500); }
else { p.close(); adb('shell', 'am', 'force-stop', 'io.tivi.androidtv'); ouvre(); await wait(2500); p = Object.assign(await page(), {ok: p.ok, bilan: p.bilan}); await wait(2500); }
await reglages(); await p.until(`/Synchronisé à/.test(document.querySelector('#settings-panel-companion').innerText)`, 25000); p.ok(!await p.js(`!!document.querySelector('.companion-new')`), apres ? 'mise à jour par-dessus : toujours associée, aucun nouveau code' : 'app fermée puis rouverte : toujours associée'); p.shot(`tele-${quoi}-apres.png`);
if (!avant || apres) { await p.go('companion:forget'); await p.key('OK'); p.ok(/^companion:stay/.test(await p.focus()) && JSON.stringify(await texte()).includes('nouveau code'), '« Ne plus synchroniser » : une question, sur « Rester associée »'); p.shot('tele-question.png'); await p.key('OK'); p.ok(/^companion:forget/.test(await p.focus()) && /Synchronisé/.test(await texte()), 'un appui de trop ne casse rien'); }
await t.send('Page.navigate', {url: 'about:blank'}); await t.send('Page.navigate', {url: `http://${AUTRE}:${PORT}/`}); await t.until(`/Inventée/.test(document.body.innerText)`, 9000); p.ok(await t.js(`key`) === cle, 'téléphone : reconnu, sans nouveau code'); console.log('  erreurs téléphone :', t.errors); t.close(); p.bilan();
