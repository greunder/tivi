// Ce que le serveur de la Fire TV refuse, essayé sur cet ordinateur avec le vrai code natif et la vraie coque.
//   node natif/serveur/test/attaques.mjs
import {spawn, spawnSync} from 'node:child_process';
import {mkdirSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {connect} from 'node:net';
import {networkInterfaces} from 'node:os';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';

const racine = fileURLToPath(new URL('../../../', import.meta.url)), natif = racine + 'natif/serveur/', pont = racine + 'build/essais/pont-attaques';
mkdirSync(racine + 'build/essais', {recursive: true});
if (spawnSync('c++', ['-std=c++17', '-O1', '-Wall', '-fsanitize=address,undefined', '-pthread', natif + 'test/pont.cpp', natif + 'kepler/Serveur.cpp', '-o', pont], {stdio: 'inherit'}).status !== 0) process.exit(1);
const {transformSync} = createRequire(racine + 'web/remux/package.json')('esbuild');
const {refusal} = await import('data:text/javascript;base64,' + Buffer.from(transformSync(readFileSync(racine + 'src/gateway.ts', 'utf8'), {loader: 'ts', format: 'esm'}).code).toString('base64'));
const wait = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const ok = (c, t) => { bad += c ? 0 : 1; console.log((c ? 'ok    ' : 'ÉCHEC ') + t); };

// Jamais le port d'une vraie passerelle, peut-être ouverte sur cet ordinateur.
const PORT = 47810, ici = `127.0.0.1:${PORT}`, site = `http://${ici}`;
const lance = async adresse => {
  const c = spawn(pont, [String(PORT), adresse]); process.on('exit', () => c.kill()); c.stderr.on('data', d => { console.log(String(d)); bad++; });
  let premier; const ouvert = new Promise(r => (premier = r)); c.lus = [];
  createInterface({input: c.stdout}).on('line', l => {
    const m = JSON.parse(l); if (m.addresses !== undefined) return premier(m);
    const non = refusal(m, adresse, PORT); if (!non) c.lus.push(m); if (!non && m.body.includes('muet')) return;
    const b = Buffer.from(non ? '{}' : m.method === 'GET' ? '<p>page é</p>' : '{"dit":"é"}'); c.stdin.write(`${m.id} ${non || 200} ${b.length} application/json\n`); c.stdin.write(b);
  });
  return Object.assign(c, await ouvert);
};
const brut = (texte, ms = 3000, a = '127.0.0.1') => new Promise(r => { let t = ''; const s = connect(PORT, a, () => s.write(texte)); s.on('data', d => (t += d)).on('close', () => r(t)).on('error', () => r(t)); setTimeout(() => s.destroy(), ms); });
const statut = t => +/^HTTP\/1\.1 (\d+)/.exec(t)?.[1] || 0;
const poste = (o = {}, b = '{}') => { const h = {host: ici, origin: site, 'content-type': 'application/json', ...o.h}; return Buffer.concat([Buffer.from(`${o.m ?? 'POST'} ${o.p ?? '/api'} HTTP/1.1\r\n${Object.entries(h).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\ncontent-length: ${Buffer.byteLength(b)}\r\n\r\n`), Buffer.from(b)]); };
const lit = `GET / HTTP/1.1\r\nhost: ${ici}\r\n\r\n`;

let c = await lance('127.0.0.1'); ok(!c.failed, 'ouvert ' + c.failed);
const page = await brut(lit); ok(statut(page) === 200 && page.endsWith('<p>page é</p>') && page.includes("frame-ancestors 'none'"), 'la page, avec ses protections');
const bon = await brut(poste({}, '{"a":"é"}')); ok(statut(bon) === 200 && c.lus.at(-1).body === '{"a":"é"}', 'une demande de la page');
const avant = c.lus.length;
const refus = [
  ['nom d’un autre site (DNS rebinding)', 403, poste({h: {host: 'piege.test:' + PORT, origin: 'http://piege.test:' + PORT}})],
  ['le même, pour lire la page', 403, `GET / HTTP/1.1\r\nhost: piege.test:${PORT}\r\n\r\n`], ['sans hôte', 403, 'GET / HTTP/1.1\r\n\r\n'], ['adresse sans le port', 403, 'GET / HTTP/1.1\r\nhost: 127.0.0.1\r\n\r\n'],
  ['page d’un autre site', 403, poste({h: {origin: 'http://piege.test'}})], ['origine cachée', 403, poste({h: {origin: 'null'}})], ['sans origine', 403, poste({h: {origin: ''}})], ['origine à demi vraie', 403, poste({h: {origin: site + '.piege.test'}})],
  ['autre site, dit par le navigateur', 403, poste({h: {'sec-fetch-site': 'cross-site'}})], ['formulaire', 403, poste({h: {'content-type': 'text/plain'}})], ['adresse inconnue', 404, poste({p: '/api/state'})], ['fichier', 404, `GET /../../data HTTP/1.1\r\nhost: ${ici}\r\n\r\n`],
  ['autre méthode', 405, `OPTIONS / HTTP/1.1\r\nhost: ${ici}\r\n\r\n`], ['deux hôtes', 400, `GET / HTTP/1.1\r\nhost: ${ici}\r\nHost: piege.test\r\n\r\n`], ['deux longueurs', 400, poste({h: {'Content-Length': '5'}})], ['longueur négative', 400, `POST /api HTTP/1.1\r\nhost: ${ici}\r\ncontent-length: -1\r\n\r\n`],
  ['morceaux', 400, `POST /api HTTP/1.1\r\nhost: ${ici}\r\ntransfer-encoding: chunked\r\n\r\n0\r\n\r\n`], ['demande trop grande', 413, `POST /api HTTP/1.1\r\nhost: ${ici}\r\ncontent-length: 3000000\r\n\r\n`], ['en-tête trop grand', 413, `GET / HTTP/1.1\r\nx: ${'a'.repeat(20000)}\r\n\r\n`],
  ['pas du HTTP', 400, 'bonjour\r\n\r\n'], ['texte abîmé', 400, poste({}, Buffer.from([0x22, 0xff, 0xc0, 0x22]))], ['moitié de caractère', 400, poste({}, Buffer.from([0x22, 0xed, 0xa0, 0x80]))], ['en-tête abîmé', 400, Buffer.concat([Buffer.from('GET / HTTP/1.1\r\nx: '), Buffer.from([0xff]), Buffer.from('\r\n\r\n')])],
];
for (const [nom, attendu, texte] of refus) { const s = statut(await brut(texte)); ok(s === attendu, `refusé, ${nom} : ${s}`); }
ok(c.lus.length === avant, 'l’app n’a rien lu de tout cela');
const gros = await brut(poste({}, JSON.stringify('é'.repeat(900000))), 5000); ok(statut(gros) === 200 && c.lus.at(-1).body.length === 900002, 'une grande demande permise passe entière');
const autre = Object.values(networkInterfaces()).flat().find(a => a.family === 'IPv4' && !a.internal)?.address;
if (autre) ok(await brut(lit, 1000, autre) === '', 'rien n’est ouvert sur l’autre adresse de l’appareil');
const lents = Array.from({length: 40}, () => { const s = connect(PORT, '127.0.0.1', () => s.write('GET / HT')); return s.on('error', () => 0); }); await wait(400);
ok(statut(await brut(lit, 1500)) === 0, 'un appareil n’a que huit places'); const t0 = Date.now(); let encore; do { await wait(500); encore = statut(await brut(lit, 1500)); } while (encore !== 200 && Date.now() - t0 < 15000); ok(encore === 200, `places lentes reprises en ${Math.round((Date.now() - t0) / 1000)} s`); lents.forEach(s => s.destroy());
const muet = brut(poste({}, '"muet"'), 20000), t1 = Date.now(); await wait(400); const fin = new Promise(r => c.on('close', r)); c.stdin.write('stop\n'); const dit = statut(await muet); ok(Date.now() - t1 < 3000, 'fermé : personne n’attend, réponse ' + dit); await fin; ok(await brut(lit, 800) === '', 'fermé : plus rien ne répond');
c = await lance('127.0.0.1'); ok(!c.failed && statut(await brut(lit)) === 200, 'rouvert à la même adresse'); c.stdin.write('stop\n'); await new Promise(r => c.on('close', r));
c = await lance('203.0.113.9'); ok(!!c.failed, 'une adresse qui n’est pas à l’appareil : rien ne s’ouvre'); ok(!/127\.0\.0\.1/.test(c.addresses), 'l’appareil seul n’est pas un réseau');
console.log(bad ? `${bad} échec(s)` : 'Tout est bon'); process.exit(bad ? 1 : 0);
