// Associer une télé en tapant son code sur un téléphone : jamais les playlists des autres.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash, hkdfSync} from 'node:crypto';
import {once} from 'node:events';
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {reachable, told} from './provider.mjs';
import {commitment, pairingKeys, seal, unseal} from './secret.mjs';

const KEY = 'cle-de-la-page';
const PHONE = '203.0.113.9';
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
async function until(check, what) {
  for (let n = 0; n < 100; n++) {
    const value = await check();
    if (value) {
      return value;
    }
    await wait(30);
  }
  throw new Error(`never: ${what}`);
}

const SAVED = {
  sources: [
    {id: 'a', name: 'Ma-Playlist', provider: 'xtream', url: 'http://a.test:80', username: 'u', password: 'motdepasse'},
  ],
  activeId: 'a',
  tmdb: {enabled: false, language: 'fr', apiKey: ''},
  preferences: {},
};
const TV1 = {id: 'tv1', name: 'Salon', key: Buffer.alloc(32, 7).toString('base64')};
async function gateway(t, port, saved = {revision: 87, settings: SAVED, tvs: [TV1]}) {
  const folder = mkdtempSync(join(tmpdir(), 'tivi-'));
  const file = join(folder, 'passerelle.json');
  writeFileSync(file, JSON.stringify({key: KEY, ...saved}));
  let child;
  const start = async () => {
    child = spawn(process.execPath, [fileURLToPath(new URL('server.mjs', import.meta.url))], {
      env: {...process.env, PORT: String(port), TIVI_DATA: file, NO_OPEN: '1'},
    });
    await once(child.stdout, 'data');
  };
  t.after(() => {
    child.kill();
    rmSync(folder, {recursive: true, force: true});
  });
  await start();
  const post = (path, sent = {}, headers = {}) =>
    new Promise((resolve, reject) => {
      http
        .request(
          {port, host: '127.0.0.1', path, method: 'POST', headers: {'content-type': 'application/json', ...headers}},
          async (reply) => {
            let text = '';
            for await (const part of reply) {
              text += part;
            }
            resolve({status: reply.statusCode, text, ...JSON.parse(text || '{}')});
          },
        )
        .on('error', reject)
        .end(JSON.stringify(sent));
    });
  /** Another device: its address is not one of this computer's. */
  const phone = (path, headers = {}, sent = {}) =>
    post(path, sent, {host: `${PHONE}:${port}`, 'user-agent': 'Mozilla/5.0 (iPhone)', ...headers});
  /** What a TV does every ten seconds. */
  const counts = {};
  const sync = async (tv, message) => {
    const {session} = await post('/tv/sync', {tv: tv.id});
    const count = (counts[tv.id] = (counts[tv.id] ?? 0) + 1);
    const about = `${tv.id} ${session} ${count}`;
    const reply = await post('/tv/sync', {tv: tv.id, session, count, ...seal(tv.key, `tv ${about}`, message)});
    return reply.status === 200 ? unseal(tv.key, `gateway ${about}`, reply) : reply;
  };
  return {
    folder,
    file,
    post,
    phone,
    sync,
    restart: async () => {
      child.kill();
      await once(child, 'exit');
      await start();
    },
    scan: (code, key, share) =>
      phone('/open', {'x-code': code, ...(key ? {'x-key': key} : {}), ...(share ? {'x-share': 'yes'} : {})}),
    act: (key, name, sent) => phone(`/api/${name}`, {'x-key': key}, sent),
    state: (key = KEY) => post('/api/state', {}, {'x-key': key}),
  };
}
async function asks(post, name = 'Google TV') {
  const mine = pairingKeys();
  const {id, key, scan} = await post('/tv/pair', {name, commitment: commitment(mine.publicKey)});
  assert.equal(scan, true);
  const theirs = Buffer.from(key, 'base64');
  const both = Buffer.concat([mine.publicKey, theirs]);
  const digits = createHash('sha256').update('tivi code 2').update(both).digest().readUInt32BE(0);
  const code = String(digits % 1_000_000).padStart(6, '0');
  const shared = Buffer.from(
    hkdfSync('sha256', mine.own.computeSecret(theirs), createHash('sha256').update(both).digest(), Buffer.from('tivi sync 2'), 32),
  ).toString('base64');
  await post(`/tv/pair/${id}`, {key: mine.publicKey.toString('base64')});
  return {
    id,
    code,
    key: shared,
    status: async () => (await post(`/tv/pair/${id}`, {})).status,
    cancel: () => post(`/tv/pair/${id}`, {cancel: true}),
  };
}
const wrongFor = (...codes) => ['111111', '222222', '333333'].find((code) => !codes.includes(code));
const names = (seen) => seen.settings.sources.map(({name}) => name);
const list = (id, name, more = {}) => ({id, name, provider: 'xtream', url: `http://${id}.test:80`, username: `u-${id}`, password: `p-${id}`, ...more});
const settings = (...sources) => ({sources, activeId: sources[0]?.id ?? '', tmdb: {enabled: false, language: 'fr', apiKey: ''}, preferences: {}});
/** Nothing in it tells that others saved anything here. */
const tellsNothing = (text) => assert.doesNotMatch(text, /Ma-Playlist|a\.test|motdepasse|Salon|"others"|cle-de-la-page|Google TV 2/);

test('the code of the TV, typed on a phone, opens the page at once', async (t) => {
  const g = await gateway(t, 47840, {});
  const tv = await asks(g.post);
  const {status, key} = await g.scan(tv.code);
  assert.equal(status, 200);
  assert.equal(await tv.status(), 'accepted');
  const seen = await g.state(key);
  assert.deepEqual(seen.tvs.map(({name}) => name), ['Google TV']);
  assert.deepEqual(seen.phones.map(({name, mine}) => [name, mine]), [['iPhone', true]]);
  assert.ok(!readFileSync(g.file, 'utf8').includes(key), 'only a trace of it is kept');
  // An invented playlist, from the phone to the TV.
  await g.act(key, 'source', {source: {name: 'Essai', url: 'http://essai.test', username: 'x', password: 'y'}});
  const {settings: got} = await g.sync(tv, {revision: 0, settings: settings()});
  assert.deepEqual(got.sources.map(({name, password}) => [name, password]), [['Essai', 'y']]);
  // The phone is still known after the gateway starts again, and so is the TV.
  await g.restart();
  assert.deepEqual(names(await g.state(key)), ['Essai']);
  assert.ok((await g.sync(tv, {revision: 0})).settings);
});

test('one device playing both the TV and the phone learns nothing of what is saved', async (t) => {
  const g = await gateway(t, 47841);
  await g.sync(TV1, {revision: 87, kept: {favorites: [{id: 'x'}], history: [], positions: {}}});
  const tv = await asks(g.post);
  const {key, text} = await g.scan(tv.code);
  tellsNothing(text);
  const seen = await g.state(key);
  tellsNothing(seen.text);
  assert.deepEqual([names(seen), seen.tvs.length, seen.phones.length, seen.update], [[], 1, 1, undefined]);
  const heard = await g.sync(tv, {revision: 0, settings: settings(), offers: true});
  tellsNothing(JSON.stringify(heard));
  assert.deepEqual(heard.offers, []);
  assert.deepEqual(names({settings: heard.settings ?? settings()}), []);
  // Every revision, and the very name of a kept file: still nothing.
  for (const revision of [0, 1, 87, 88]) {
    tellsNothing(JSON.stringify(await g.sync(tv, {revision})));
  }
  const file = createHash('sha256').update('tv1').digest('hex').slice(0, 32);
  assert.equal((await g.sync(tv, {revision: 0, restore: file})).kept, undefined);
  for (const [name, sent] of [
    ['pair', {id: 'x', accept: true}],
    ['update', {}],
    ['update/check', {}],
    ['source/account', {id: 'a'}],
    ['source/delete', {id: 'a'}],
    ['categories', {id: 'a', kind: 'live'}],
    ['active', {id: 'a'}],
    ['source', {source: {id: 'a', name: 'b', url: 'http://b.test', username: 'u'}}],
    ['tv/delete', {id: 'tv1'}],
    ['tv/rename', {id: 'tv1', name: 'Pris'}],
  ]) {
    const answer = await g.act(key, name, sent);
    tellsNothing(answer.text);
  }
  assert.deepEqual(names(await g.state()), ['Ma-Playlist']);
  assert.deepEqual((await g.state()).tvs.map(({name}) => name), ['Salon']);
  // The same account entered there does not open the others: it can be overheard at home.
  await g.sync(tv, {revision: 0, settings: settings({...SAVED.sources[0], id: 'z', name: 'Copie'})});
  assert.deepEqual(names(await g.state(key)), ['Copie']);
  const third = await asks(g.post);
  await g.scan(third.code, key);
  tellsNothing((await g.state(key)).text.replaceAll('Google TV 2', '').replaceAll('a.test', ''));
});

test('an authorised phone gives its playlists to a TV that lost its pairing', async (t) => {
  const g = await gateway(t, 47842);
  const {code: invited} = await g.post('/api/phone/invite', {}, {'x-key': KEY});
  const {key} = await g.scan(invited);
  const box = await asks(g.post);
  assert.equal((await g.scan(box.code, key)).key, key, 'it keeps its key');
  const mine = settings(...SAVED.sources, list('b', 'Sur-la-box'));
  const {settings: got} = await g.sync(box, {revision: 0, settings: mine, renames: true});
  assert.deepEqual((got ?? mine).sources.map(({id}) => id), ['a', 'b']);
  const seen = await g.state(key);
  assert.deepEqual(names(seen), ['Ma-Playlist', 'Sur-la-box']);
  assert.equal(seen.tvs.length, 2);
  assert.equal(seen.phones.length, 1);
});

test('an unknown phone keeps the playlists the TV has; an authorised one joins both later', async (t) => {
  const g = await gateway(t, 47843);
  const box = await asks(g.post);
  const {key: son} = await g.scan(box.code);
  const first = await g.sync(box, {revision: 0, settings: settings(list('b', 'Sur-la-box'), {...SAVED.sources[0], id: 'z'}), kept: {favorites: [{id: 'f'}]}});
  assert.deepEqual(names(await g.state(son)), ['Sur-la-box', 'Ma-Playlist']);
  assert.equal((await g.state()).others.length, 1);
  const {code: invited} = await g.post('/api/phone/invite', {}, {'x-key': KEY});
  const {key} = await g.scan(invited);
  const {page} = await g.sync(box, {revision: first.revision, open: true});
  const asked = await g.scan(page.code, key);
  assert.deepEqual([asked.share, asked.key], ['Google TV', undefined], 'the person decides first');
  assert.equal((await g.scan(page.code, key, true)).key, key);
  const next = await g.sync(box, {revision: first.revision});
  assert.deepEqual(next.settings.sources.map(({id, name}) => [id, name]), [['a', 'Ma-Playlist'], ['b', 'Sur-la-box']], 'nothing lost, no double');
  assert.equal((await g.state(son)).status, 401);
  const {offers} = await g.sync(TV1, {revision: 87, offers: true});
  assert.equal(offers.length, 1, 'its favourites came along');
});

test('two TVs: one phone manages both, or each has its own', async (t) => {
  const g = await gateway(t, 47844, {});
  const one = await asks(g.post);
  const {key} = await g.scan(one.code);
  const two = await asks(g.post);
  await g.scan(two.code, key);
  assert.deepEqual((await g.state(key)).tvs.map(({name}) => name), ['Google TV', 'Google TV 2']);
  const three = await asks(g.post);
  const {key: other} = await g.scan(three.code);
  await g.act(other, 'source', {source: {name: 'Privée', url: 'http://p.test', username: 'x', password: 'y'}});
  assert.deepEqual(names(await g.state(key)), []);
  assert.deepEqual((await g.state(other)).tvs.map(({name}) => name), ['Google TV']);
  assert.equal((await g.sync(one, {revision: 0, settings: settings()})).settings, undefined);
});

test('wrong codes from elsewhere end the guessing, also with a key anyone can get', async (t) => {
  const g = await gateway(t, 47845);
  const mine = await asks(g.post);
  const {key} = await g.scan(mine.code);
  const tv = await asks(g.post);
  for (let n = 0; n < 10; n++) {
    assert.equal((await g.scan(wrongFor(tv.code), n % 2 ? key : undefined)).status, 403);
  }
  assert.equal((await g.scan(tv.code)).status, 429);
  assert.equal((await g.scan(tv.code, key)).status, 429);
  assert.equal(await tv.status(), 'waiting');
  assert.ok((await g.post('/open', {}, {'x-code': tv.code})).key, 'still possible on this computer');
});

test('a code is read once, and goes when the TV leaves the screen', async (t) => {
  const g = await gateway(t, 47846);
  const tv = await asks(g.post);
  assert.equal((await g.scan(tv.code)).status, 200);
  assert.equal((await g.scan(tv.code)).status, 403);
  const gone = await asks(g.post);
  await gone.cancel();
  assert.equal((await g.scan(gone.code)).status, 403);
  const {code} = await g.post('/api/phone/invite', {}, {'x-key': KEY});
  assert.ok((await g.scan(code)).key);
  assert.equal((await g.scan(code)).status, 403);
});

test('"Autoriser" on the computer still shares the saved playlists, and only there', async (t) => {
  const g = await gateway(t, 47847);
  const tv = await asks(g.post);
  const [request] = (await g.state()).requests;
  assert.deepEqual([request.name, request.code], ['Google TV', tv.code]);
  const accept = (headers) => g.post('/api/pair', {id: tv.id, accept: true}, headers);
  assert.equal((await accept({'x-key': KEY, host: 'piege.test:47847'})).status, 403);
  assert.equal((await accept({'x-key': KEY, origin: 'http://piege.test'})).status, 403);
  assert.equal((await accept({origin: 'http://127.0.0.1:47847'})).status, 401);
  assert.equal((await g.post('/open', {}, {'x-code': tv.code, host: 'piege.test:47847'})).status, 403);
  assert.equal((await g.post('/open', {}, {'x-code': tv.code, origin: 'null'})).status, 403);
  assert.equal(await tv.status(), 'waiting');
  assert.equal((await accept({'x-key': KEY, origin: 'http://127.0.0.1:47847'})).status, 200);
  assert.deepEqual((await g.sync(tv, {revision: 0})).settings.sources.map(({id}) => id), ['a']);
});

test('requests in a burst are limited, and those never used make room', async (t) => {
  const g = await gateway(t, 47848);
  const tvs = [await asks(g.post), await asks(g.post), await asks(g.post)];
  assert.equal((await g.post('/tv/pair', {commitment: commitment(pairingKeys().publicKey)})).status, 429);
  for (const {code} of tvs) {
    await g.scan(code);
  }
  await g.sync(tvs[0], {revision: 0, settings: settings()});
  let refused = 0;
  for (let n = 0; n < 20; n++) {
    const {id, status} = await g.post('/tv/pair', {commitment: commitment(pairingKeys().publicKey)});
    if (status === 429) {
      refused++;
    } else {
      await g.post(`/tv/pair/${id}`, {key: 'AAAA'});
    }
  }
  assert.ok(refused >= 10, `${refused} refused`);
  assert.equal((await g.state()).tvs.length, 1);
});

test('a TV apart that is taken away leaves nothing, and an older gateway would not know it', async (t) => {
  const g = await gateway(t, 47849);
  const tv = await asks(g.post);
  const {key} = await g.scan(tv.code);
  const saved = JSON.parse(readFileSync(g.file, 'utf8'));
  assert.equal(saved.tvs.length, 1);
  assert.equal(saved.phones.length, 0);
  await g.post('/api/tv/delete', {id: tv.id}, {'x-key': KEY});
  assert.equal((await g.sync(tv, {revision: 0})).status, 401);
  const [phone] = (await g.state(key)).phones;
  await g.act(key, 'phone/delete', {id: phone.id});
  assert.deepEqual(JSON.parse(readFileSync(g.file, 'utf8')).apart, {});
});

test('the phone of a TV apart cannot make this computer read its own services', async (t) => {
  const secret = http.createServer((request, reply) => reply.end('#EXTM3U\n#EXTINF:-1 group-title="G",Interne\nhttp://x.test/1.ts'));
  secret.listen(47859);
  t.after(() => secret.close());
  await once(secret, 'listening');
  const g = await gateway(t, 47850);
  const tv = await asks(g.post);
  const {key} = await g.scan(tv.code);
  for (const host of ['127.0.0.1', 'localhost', '[::1]', '0.0.0.0', '2130706433', '[::ffff:127.0.0.1]']) {
    const answer = await g.act(key, 'source/check', {source: {name: 'n', provider: 'm3u', url: `http://${host}:47859/l.m3u`}});
    assert.equal(answer.status, 400, host);
    assert.match(answer.text, /pas autorisée/, host);
  }
  const {text} = await g.post('/api/source/check', {source: {name: 'n', provider: 'm3u', url: 'http://127.0.0.1:47859/l.m3u'}}, {'x-key': KEY});
  assert.match(text, /1 titres/);
  const home = {en0: [{address: '192.168.1.5', cidr: '192.168.1.5/24', family: 'IPv4', internal: false}]};
  assert.deepEqual(
    ['192.168.1.9', '192.168.1.5', '192.168.2.9', '10.0.0.1', '169.254.169.254', '8.8.8.8', 'fe80::1', '2606:4700::1'].map((ip) => reachable(ip, home)),
    [true, false, false, false, false, true, false, true],
  );
});

test('what fails names the playlist and says what to do', async () => {
  const source = {name: 'test'};
  const failure = (more) => Object.assign(new Error('Le serveur refuse la connexion (403).'), more);
  const yes = async () => true;
  const say = (more, info, connected = yes) => told(failure(more), source, info, connected);
  assert.match(await say({why: 'ENOTFOUND'}), /^« test » : son serveur est introuvable/);
  assert.match(await say({why: 'ENOTFOUND'}, undefined, async () => false), /plus accès à internet/);
  assert.match(await say({why: 'late'}), /pas répondu à temps/);
  assert.match(await say({why: 'ECONNREFUSED'}), /ne répond pas/);
  assert.match(await say({status: 403}), /^« test » : le serveur refuse la connexion \(403\)/);
  assert.match(await say({status: 403}, {state: 'active', until: 1000}), /l’abonnement a expiré le/);
});
