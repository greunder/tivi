// node --test natif/film/test/film.test.mjs : le relais, compilé ici, devant un fournisseur inventé.
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import http from 'node:http';
import {request} from 'node:http';
import {networkInterfaces, tmpdir} from 'node:os';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {after, before, test} from 'node:test';
import {fileURLToPath} from 'node:url';

const natif = fileURLToPath(new URL('../', import.meta.url));
const dossier = mkdtempSync(join(tmpdir(), 'film-'));
const wait = ms => new Promise(r => setTimeout(r, ms));
const FILM = Buffer.alloc(8 * 1024 * 1024, 0).map((_, i) => (i * 31 + (i >> 8)) & 255);
let relais, dire, fournisseur, base, vues = [], ouvertes = 0, plus = 0, mode = 'ok';

before(async () => {
  assert.equal(spawnSync('c++', ['-std=c++17', '-O1', '-fsanitize=address,undefined', '-pthread', natif + 'test/hote.cpp', natif + 'kepler/Film.cpp', '-o', dossier + '/hote'], {stdio: 'inherit'}).status, 0);
  relais = spawn(dossier + '/hote', {stdio: ['pipe', 'pipe', 'inherit']});
  const lignes = createInterface({input: relais.stdout})[Symbol.asyncIterator]();
  dire = async t => { relais.stdin.write(t + '\n'); return (await lignes.next()).value; };
  fournisseur = http.createServer((q, r) => {
    vues.push({url: q.url, range: q.headers.range, hote: q.headers.host, agent: q.headers['user-agent']});
    ouvertes++; plus = Math.max(plus, ouvertes); q.socket.once('close', () => ouvertes--);
    if (q.url.startsWith('/passe')) return r.writeHead(302, {location: '/film?jeton=1'}).end();
    if (q.url === '/boucle') return r.writeHead(302, {location: '/boucle'}).end();
    if (q.url === '/interdit') return r.writeHead(403).end('secret');
    if (q.url === '/https') return r.writeHead(302, {location: 'https://film.test/x'}).end();
    if (mode === 'jeton perdu' && q.url.startsWith('/film?')) { mode = 'ok'; return r.writeHead(410).end(); }
    if (q.url === '/entier') return r.writeHead(200, {'content-length': FILM.length}).end(FILM);
    if (q.url === '/morceaux') { r.writeHead(200); r.write(FILM.subarray(0, 1000)); return r.end(FILM.subarray(1000, 3000)); }
    const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? 'bytes=0-'), de = +m[1], a = m[2] ? +m[2] : FILM.length - 1;
    r.writeHead(206, {'content-type': 'video/x-matroska', 'content-range': `bytes ${de}-${a}/${FILM.length}`, 'content-length': a - de + 1, 'set-cookie': 'a=b'});
    if (mode === 'coupe') return r.write(FILM.subarray(de, de + 70000), () => q.socket.destroy());
    if (q.url === '/lent') { let i = de; const t = setInterval(() => { if (i > a) { clearInterval(t); return r.end(); } r.write(FILM.subarray(i, i += 1000)); }, 20); return q.socket.once('close', () => clearInterval(t)); }
    r.end(FILM.subarray(de, a + 1));
  }).listen(0, '127.0.0.1');
  await new Promise(r => fournisseur.once('listening', r));
  base = `http://127.0.0.1:${fournisseur.address().port}`;
});
after(() => { relais.kill(); fournisseur.closeAllConnections(); fournisseur.close(); rmSync(dossier, {recursive: true}); });
const lire = (u, range, init = {}) => fetch(u, {...init, headers: range ? {range} : {}});
const neuf = async chemin => { vues = []; plus = 0; mode = 'ok'; return dire('open ' + base + chemin); };

test('le film arrive entier et par parties, lisible par la page', async () => {
  const u = await neuf('/film');
  assert.match(u, /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{48}$/);
  assert.ok(Buffer.from(await (await lire(u, 'bytes=0-')).arrayBuffer()).equals(FILM));
  const r = await lire(u, 'bytes=5000000-5999999');
  assert.equal(r.status, 206);
  assert.equal(r.headers.get('content-range'), `bytes 5000000-5999999/${FILM.length}`);
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
  assert.match(r.headers.get('access-control-expose-headers'), /Content-Range/);
  assert.match(r.headers.get('x-vega-took'), /^\d+$/);
  assert.equal(r.headers.get('set-cookie'), null);
  assert.ok(Buffer.from(await r.arrayBuffer()).equals(FILM.subarray(5000000, 6000000)));
  assert.equal(vues[0].agent, 'tivi');
  assert.equal(vues[0].hote, base.slice(7));
  const o = await fetch(u, {method: 'OPTIONS'});
  assert.equal(o.status, 204);
  assert.equal(o.headers.get('access-control-allow-private-network'), 'true');
});
test('redirections : suivies, retenues pour les sauts, refaites quand elles ne valent plus', async () => {
  const u = await neuf('/passe');
  await (await lire(u, 'bytes=0-99')).arrayBuffer(); await (await lire(u, 'bytes=100-199')).arrayBuffer();
  assert.deepEqual(vues.map(v => v.url), ['/passe', '/film?jeton=1', '/film?jeton=1']);
  mode = 'jeton perdu'; vues = [];
  const r = await lire(u, 'bytes=200-299');
  assert.ok(Buffer.from(await r.arrayBuffer()).equals(FILM.subarray(200, 300)));
  assert.deepEqual(vues.map(v => v.url), ['/film?jeton=1', '/passe', '/film?jeton=1']);
});
test('une seule connexion au fournisseur, même quand la page saute partout', async () => {
  const u = await neuf('/lent');
  const abandons = [];
  for (let i = 0; i < 13; i++) { const c = new AbortController(); abandons.push(lire(u, `bytes=${i * 1000}-`, {signal: c.signal}).then(r => r.arrayBuffer()).catch(() => 0)); await wait(i % 3 ? 5 : 60); if (i % 2) c.abort(); }
  await wait(300);
  assert.equal(plus, 1, `${plus} à la fois`); assert.equal(ouvertes, 1);
  await dire('close'); await Promise.all(abandons); await wait(150);
  assert.equal(ouvertes, 0, 'fermer le film ferme la connexion');
  assert.equal((await lire(u)).status, 404, 'et oublie son adresse');
});
test('la page qui raccroche libère la connexion aussitôt', async () => {
  const u = await neuf('/lent'); const c = new AbortController();
  const r = await lire(u, 'bytes=0-', {signal: c.signal}); await r.body.getReader().read();
  assert.equal(ouvertes, 1); c.abort(); await wait(250); assert.equal(ouvertes, 0);
});
test('une page en pause ne fait pas tout charger', async () => {
  const u = await neuf('/film'); const c = new AbortController();
  const r = await lire(u, 'bytes=0-', {signal: c.signal}); await r.body.getReader().read(); await wait(500);
  const {bytes, open} = JSON.parse(await dire('status'));
  assert.equal(open, 1); assert.ok(bytes < FILM.length, `${bytes} octets`); c.abort();
});
test('ce n’est pas un relais ouvert', async () => {
  const u = new URL(await neuf('/film'));
  const demande = (chemin, headers = {}, method = 'GET') => new Promise((oui, non) => request({host: '127.0.0.1', port: u.port, path: chemin, method, headers}, r => { r.resume(); oui(r.statusCode); }).on('error', non).end());
  assert.equal(await demande('/'), 404);
  assert.equal(await demande('/' + '0'.repeat(48)), 404);
  assert.equal(await demande(base + '/film'), 404);
  assert.equal(await demande(u.pathname, {host: 'site.test'}), 404);
  assert.equal(await demande(u.pathname, {host: 'localhost:' + u.port}), 404);
  assert.equal(await demande(u.pathname, {}, 'POST'), 405);
  assert.equal(vues.length, 0, 'rien n’est parti');
  const ip = Object.values(networkInterfaces()).flat().find(i => i.family === 'IPv4' && !i.internal)?.address;
  if (ip) await assert.rejects(fetch(`http://${ip}:${u.port}${u.pathname}`), 'fermé au réseau');
  const avant = u.href; await dire('open ' + base + '/film');
  assert.equal((await fetch(avant)).status, 404, 'un nouveau film remplace l’adresse');
});
test('adresses et réponses refusées, sans rien révéler', async () => {
  for (const a of ['https://film.test/a', 'file:///etc/passwd', 'http://a:b@film.test/', 'http://film.test/a b', 'ftp://film.test/', 'http://']) assert.equal(await dire('open ' + a), '', a);
  let r = await lire(await neuf('/interdit')); assert.equal(r.status, 403); assert.equal(await r.text(), '');
  for (const [chemin, raison] of [['/boucle', 'hops'], ['/https', 'address']]) { r = await lire(await neuf(chemin)); assert.equal(r.status, 502); assert.equal(await r.text(), raison); }
  r = await lire(await neuf('/entier'), 'bytes=500-600'); assert.equal(r.status, 416);
  assert.equal((await lire(await neuf('/entier'))).status, 200);
  assert.ok(Buffer.from(await (await lire(await neuf('/morceaux'))).arrayBuffer()).equals(FILM.subarray(0, 3000)));
  assert.equal(await dire('status').then(t => /http|127|film/.test(t)), false);
});
test('un fournisseur qui coupe : la page le voit, et reprend', async () => {
  const u = await neuf('/film'); mode = 'coupe';
  await assert.rejects(lire(u, 'bytes=0-').then(r => r.arrayBuffer())); mode = 'ok';
  assert.equal((await (await lire(u, 'bytes=70000-79999')).arrayBuffer()).byteLength, 10000);
});
