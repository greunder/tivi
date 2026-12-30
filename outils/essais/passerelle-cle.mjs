// La page que la Fire TV sert elle-même, de bout en bout : le vrai serveur natif (compilé ici), la vraie coque (src/gateway.ts),
// l'app dans un Chrome et les téléphones dans d'autres. Données inventées seulement ; jamais le port d'une vraie passerelle.
import {spawn, spawnSync} from 'node:child_process'; import {mkdirSync, readFileSync} from 'node:fs'; import {createRequire} from 'node:module'; import {connect} from 'node:net'; import {createInterface} from 'node:readline'; import {fileURLToPath} from 'node:url';
const TELE = process.env.TELE = '47820'; const {pret, wait} = await import('./base.mjs'), {pilote} = await import('./pilote.mjs');
const racine = fileURLToPath(new URL('../../', import.meta.url)), natif = racine + 'natif/serveur/', pont = racine + 'build/essais/pont'; mkdirSync(racine + 'build/essais', {recursive: true});
if (spawnSync('c++', ['-std=c++17', '-O1', '-pthread', natif + 'test/pont.cpp', natif + 'kepler/Serveur.cpp', '-o', pont], {stdio: 'inherit'}).status !== 0) process.exit(1);
const {transformSync} = createRequire(racine + 'web/remux/package.json')('esbuild'), ts = f => import('data:text/javascript;base64,' + Buffer.from(transformSync(readFileSync(racine + 'src/' + f, 'utf8'), {loader: 'ts', format: 'esm'}).code).toString('base64'));
const [{createGateway}, {PAGE}] = [await ts('gateway.ts'), await ts('gateway-page.ts')];
await fetch('http://127.0.0.1:4801/ctl?lent=0&img=0&epg=0&mode=ok&film=film.mp4');

// La clé croit être à 10.0.2.x:4780 ; les Chrome des téléphones mènent cette adresse au serveur ouvert ici.
let adresse = process.env.CAPTURES ? '192.168.1.20' : '10.0.2.16', c, fini = Promise.resolve(); const entendus = []; process.on('exit', () => c?.kill());
const serveur = {addresses: () => adresse,
  start(_, port, f) { if (port !== 4780) return 'pris'; fini = fini.then(() => new Promise(r => { const it = spawn(pont, [TELE, '127.0.0.1']); c = it; createInterface({input: it.stdout}).on('line', l => { if (/"addresses"/.test(l)) return r(it); entendus.push(l); f(l); }); })); return ''; },
  stop() { fini = fini.then(it => new Promise(r => { it.on('close', r); it.stdin.write('stop\n'); })); },
  reply(id, status, type, body) { const b = Buffer.from(body); c.stdin.write(`${id} ${status} ${b.length} ${type}\n`); c.stdin.write(b); }};
let p; const coque = createGateway(serveur, s => void p?.js(s).catch(() => 0), PAGE), tot = [];
p = await pret(0, 4711, 'demo', async ({send, oreilles}) => {
  oreilles['Runtime.bindingCalled'] = ({payload}) => { const m = JSON.parse(payload); if (/^gateway/.test(m.type)) p ? coque.receive(m) : tot.push(m); };
  await send('Runtime.addBinding', {name: 'versCoque'});
  await send('Page.addScriptToEvaluateOnNewDocument', {source: `{const f=window.fetch.bind(window);window.fetch=(u,o)=>f(typeof u==='string'?u.replace('203.0.113.9','127.0.0.1'):u,o)}{let w;Object.defineProperty(window,'ReactNativeWebView',{configurable:true,get:()=>w,set:v=>{w={postMessage(t){v.postMessage(t);versCoque(t)}}}})}`});
}); tot.forEach(m => coque.receive(m));
const img = (q, n) => process.env.CAPTURES ? q.shot(`${process.env.CAPTURES}/${n}.png`) : 0;
await p.menu('settings'); await p.go('settings:companion'); await p.key('OK'); await p.until(`!!document.querySelector('.companion-page-code')`);
const texte = () => p.js(`document.querySelector('#settings-panel-companion').innerText`), lit = q => p.js(`document.querySelector('${q}')?.innerText??''`), code = async () => (await lit('.companion-page-code')).replace(/\D/g, '');
p.ok(await lit('.companion-address') === `http://${adresse}:4780` && await p.js(`!!document.querySelector('.qr-code')`), 'adresse, code et QR code dès l’ouverture, sans ordinateur'); await img(p, 'cle-code');
if (process.env.CAPTURES) { adresse = '10.0.2.16'; await p.until(`document.querySelector('.companion-address')?.innerText==='http://10.0.2.16:4780'`, 9000); await fini; await wait(300); }
const brut = (t, ms = 3000) => new Promise(r => { const s = connect(+TELE, '127.0.0.1', () => s.write(t)); let d = ''; s.on('data', x => (d += x)).on('close', () => r(+d.split(' ')[1] || 0)).on('error', () => r(0)); setTimeout(() => s.destroy(), ms); });
const poste = b => brut(`POST /api HTTP/1.1\r\nhost: ${adresse}:4780\r\norigin: http://${adresse}:4780\r\ncontent-type: application/json\r\ncontent-length: ${Buffer.byteLength(b)}\r\n\r\n${b}`);
p.ok(await poste('{"id":"x","count":1}') === 401 && await poste('{') === 400, 'sans code, ou illisible : refusé');
const naviguer = async hash => { const t = await pilote(0, `http://${adresse}:4780/${hash}`, [390, 844]); return Object.assign(t, {texte: () => t.js(`document.body.innerText`), vu: (r, ms) => t.until(`${r}.test(document.body.innerText)`, ms), bouton: m => t.js(`[...document.querySelectorAll('main button')].find(e=>e.innerText.trim()==='${m}').click()`), taper: v => t.js(`(()=>{const e=document.querySelector('input.code');e.value='${v}';e.form.requestSubmit()})()`), champ: (n, v) => t.js(`(()=>{const e=document.querySelector('[name="${n}"]');e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))})()`)}); };
const t = await naviguer(''); await t.until(`document.querySelector('input.code')`); const bon = await code(); await t.taper(bon === '111111' ? '222222' : '111111'); await t.vu('/Ce n’est pas le code/'); p.ok(!/Démo Salon/.test(await t.texte()), 'mauvais code : rien ne s’affiche');
await t.taper(bon); await t.vu('/Démo Salon/'); p.ok(await code() !== bon && /Appareils autorisés/.test(await texte()), 'bon code : les playlists s’affichent, et le code a servi'); await img(p, 'cle-appareil'); await img(t, 'cle-telephone');
p.ok(!/Démo Salon|\\"demo\\"|4801/.test(entendus.join('\n')) && !entendus.some(l => l.includes(`"${bon}`)), 'ni le code ni les données ne circulent en clair');
p.ok(await poste(JSON.parse(entendus.filter(l => /"path":"\/api"/.test(l) && /\\"data\\"/.test(l)).at(-1)).body) === 409, 'demande répétée refusée');
await t.bouton('Modifier'); await t.until(`document.querySelector('[name="name"]').value==='Démo Salon'`); p.ok(await t.js(`document.querySelector('[name="password"]').value===''&&!JSON.stringify(state).includes('"password"')`), 'mot de passe jamais renvoyé'); await t.bouton('Annuler');
for (const [n, v] of [['name', 'Deuxième'], ['url', `http://203.0.113.9:${process.env.FOURNISSEUR ?? 4801}`], ['username', 'demo2'], ['password', 'demo']]) await t.champ(n, v); await t.bouton('Enregistrer'); await t.until(`[...document.querySelectorAll('main button')].filter(e=>e.innerText==='Modifier').length===2`);
await p.go('settings:playlists'); await p.key('OK'); await wait(700); p.ok(/Deuxième/.test(await p.js(`document.body.innerText`)), 'ajoutée depuis le téléphone, la télé la montre');
await t.js(`[...document.querySelectorAll('[role=tab]')].find(e=>/Chaînes/.test(e.innerText)).click()`); await t.vu('/celle de la télé elle-même/'); p.ok(true, 'la télé ne lit jamais une adresse qui mène à elle-même');
await t.js(`(e=>{e.value=[...e.options].find(o=>o.text==='Deuxième').value;e.dispatchEvent(new Event('change'))})(document.querySelector('[aria-label=Playlist]'))`); await t.until(`document.querySelectorAll('.cat').length>0`, 15000); p.ok(true, 'catégories lues par la télé');
await p.go('settings:companion'); await p.key('OK'); await p.until(`!!document.querySelector('.companion-page-code')`);
const s = await naviguer(`#code=${await code()}`); await s.vu('/Deuxième/'); p.ok(true, 'deuxième navigateur, par le QR code : mêmes playlists');
// Tivi derrière une autre app, puis de retour ; ensuite une autre adresse.
coque.show(false); await wait(600); p.ok(await brut(`GET / HTTP/1.1\r\nhost: ${adresse}:4780\r\n\r\n`, 1000) === 0, 'Tivi quitté ou en veille : la télé ne répond plus'); await s.vu('/Ouvrez Tivi sur la télé/', 15000); p.ok(true, 'le téléphone dit « Ouvrez Tivi sur la télé »');
coque.show(true); await s.vu('/Télé connectée/', 25000); await s.js(`api('state').then(()=>0)`); p.ok(true, 'Tivi rouvert : le téléphone revient seul, sans code');
const avant = adresse; adresse = '10.0.2.17'; await p.until(`document.querySelector('.companion-address')?.innerText==='http://10.0.2.17:4780'`, 9000); await wait(400); p.ok(await brut(`GET / HTTP/1.1\r\nhost: ${avant}:4780\r\n\r\n`, 1500) === 403, 'nouvelle adresse affichée seule, l’ancienne est refusée');
adresse = ''; await p.until(`/pas sur le réseau de la maison/.test(document.querySelector('#settings-panel-companion').innerText)`, 9000); adresse = '10.0.2.17'; await p.until(`!!document.querySelector('.companion-page-code')`, 9000); p.ok(true, 'Wi-Fi coupé puis revenu : la télé le dit, puis tout revient');
const v = await naviguer(''); await v.until(`document.querySelector('input.code')`); const juste = await code(); for (let i = 0; i < 5; i++) { await v.taper(juste === '000000' ? '999999' : '000000'); await wait(500); }
p.ok(await code() === '' && /dans une minute/.test(await texte()), 'cinq codes faux : plus de code pendant une minute'); await v.taper(juste); await wait(600); p.ok(!/Démo Salon/.test(await v.texte()), 'l’ancien code ne marche plus'); v.close();
const nb = () => p.js(`document.querySelectorAll('.companion-phone').length`); for (let k = await nb(); k; k--) { await p.js(`document.querySelector('.companion-phone button').focus()`); await p.key('OK'); await wait(400); } p.ok(await nb() === 0, 'chaque appareil se retire depuis la télé');
p.ok(!t.errors.length && !s.errors.length, 'aucune erreur dans les pages du téléphone ' + [...t.errors, ...s.errors].slice(0, 1)); t.close(); s.close(); coque.close(); await fini;
p.bilan(); process.exit(process.exitCode ?? 0);
