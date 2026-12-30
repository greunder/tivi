import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import http from 'node:http';
import {
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {isHeading, parsePlaylist} from './provider.mjs';
import {agree, commitment, pairingKeys, seal, unseal} from './secret.mjs';
import {
  changeHidden,
  cleanSettings,
  cleanSource,
  emptySettings,
  exchange,
  masked,
  serverUrl,
} from './settings.mjs';

const source = (id, more = {}) => ({
  id,
  name: id,
  provider: 'xtream',
  url: `http://${id}.test:80`,
  username: 'u',
  password: 'p',
  ...more,
});
const settings = (...sources) => ({
  ...emptySettings(),
  sources,
  activeId: sources[0]?.id ?? '',
});
const start = (value) => ({revision: 0, settings: value, tvs: []});

test('the port stays in the address, and pasted paths go', () => {
  assert.equal(serverUrl('http://tv.test', 'xtream'), 'http://tv.test:80');
  assert.equal(serverUrl('tv.test:8080/', 'xtream'), 'http://tv.test:8080');
  assert.equal(
    serverUrl('https://tv.test/player_api.php?x=1', 'xtream'),
    'https://tv.test:443',
  );
  assert.throws(() => serverUrl('file:///etc/passwd', 'xtream'));
  assert.throws(() => cleanSource({provider: 'xtream', url: 'http://a.test'}));
});

test('a first meeting brings the sources of the TV to the gateway', () => {
  const {state, answer} = exchange(
    start(emptySettings()),
    0,
    settings(source('a')),
  );
  assert.equal(state.revision, 1);
  assert.deepEqual(
    state.settings.sources.map(({id}) => id),
    ['a'],
  );
  assert.deepEqual(answer, {revision: 1});
});

test('an account on both sides stays one, under the id of the TV', () => {
  const mine = settings(
    source('web', {url: 'http://x.test:80', hidden: {live: ['1']}}),
  );
  const theirs = settings(source('tv', {url: 'http://x.test/'}), source('b'));
  const {state} = exchange({...start(mine), revision: 3}, 0, theirs);
  assert.deepEqual(
    state.settings.sources.map(({id}) => id),
    ['tv', 'b'],
  );
  assert.deepEqual(state.settings.sources[0].hidden, {live: ['1']});
  assert.equal(state.settings.activeId, 'tv');
});

test('changes travel both ways and then rest', () => {
  const first = exchange(
    start(emptySettings()),
    0,
    settings(source('a')),
  ).state;
  // The TV removes its only source: that is a change, not a conflict.
  const emptied = exchange(first, 1, settings());
  assert.equal(emptied.state.settings.sources.length, 0);
  // The gateway hides a category: the TV asks and receives it once.
  const hidden = {
    ...first,
    revision: 2,
    settings: settings(source('a', {hidden: {movie: ['7']}})),
  };
  const {answer} = exchange(hidden, 1, undefined);
  assert.deepEqual(answer.settings.sources[0].hidden, {movie: ['7']});
  assert.deepEqual(exchange(hidden, 2, undefined).answer, {revision: 2});
});

test('unknown values are dropped and secrets never reach the page', () => {
  const clean = cleanSettings({
    ...settings(source('a')),
    tmdb: {enabled: true, apiKey: 'secret-key', language: 'xx'},
    preferences: {seekStep: 7, epg: false, other: 1},
  });
  assert.deepEqual(clean.preferences, {epg: false});
  assert.equal(clean.tmdb.language, 'fr');
  const shown = JSON.stringify(masked(clean));
  assert.ok(!shown.includes('secret-key') && !shown.includes('"password"'));
});

test('a playlist is sorted into channels and films', () => {
  assert.deepEqual(
    parsePlaylist(
      '#EXTM3U\n#EXTINF:-1 tvg-name="A, B" group-title="Sport",Chaîne 1\nhttp://a.test/live/u/p/1.ts\n#EXTINF:-1 group-title="Ciné",Film\nhttp://a.test/movie/u/p/2.mkv',
    ),
    [
      {
        name: 'Chaîne 1',
        url: 'http://a.test/live/u/p/1.ts',
        group: 'Sport',
        kind: 'live',
      },
      {
        name: 'Film',
        url: 'http://a.test/movie/u/p/2.mkv',
        group: 'Ciné',
        kind: 'movie',
      },
    ],
  );
});

test('channels taken out on the TV stay known by name', () => {
  const channels = [{id: '7', name: 'Sept'}];
  const mine = settings(source('web', {hidden: {live: ['1']}}));
  const theirs = settings(source('web', {hidden: {channels}}));
  assert.deepEqual(
    exchange(start(mine), 0, theirs).state.settings.sources[0].hidden,
    {live: ['1'], channels},
  );
});

test('a selection is taken out and put back without losing the rest', () => {
  const start = source('a', {
    hidden: {live: ['1', '2'], channels: [{id: '9', name: 'Neuf'}]},
  });
  const less = changeHidden(start, 'live', ['3', '2'], ['1']);
  assert.deepEqual(less.hidden.live, ['2', '3']);
  assert.deepEqual(less.hidden.channels, start.hidden.channels);
  const more = changeHidden(less, 'channels', [{id: '4', name: 'Quatre'}]);
  assert.deepEqual(
    more.hidden.channels.map(({name}) => name),
    ['Neuf', 'Quatre'],
  );
  const none = changeHidden(
    changeHidden(more, 'channels', [], ['9', '4']),
    'live',
    [],
    ['2', '3'],
  );
  assert.equal('hidden' in none, false);
  const lots = Array.from({length: 5001}, (_, n) => ({id: `${n}`, name: ''}));
  assert.throws(() => changeHidden(start, 'channels', lots), /5000/);
});

test('titles among the channels are left out, channels are not', () => {
  assert.equal(isHeading('-•✬● FR | TNT FRANCE | FR ●✬•-'), true);
  assert.equal(isHeading('|KURD| '), true);
  assert.equal(isHeading('AR | AL ARABY FHD |HEVC|'), false);
});

test('what the TV and the gateway say cannot be read, changed or moved', () => {
  const tv = pairingKeys();
  const gateway = pairingKeys();
  const {key, code} = agree(gateway.own, tv.publicKey);
  assert.match(code, /^\d{6}$/);
  assert.notEqual(agree(gateway.own, pairingKeys().publicKey).code, code);
  assert.throws(() => agree(gateway.own, Buffer.alloc(65, 1)));
  const sealed = seal(key, 'tv 1', {password: 'secret'});
  assert.ok(!Buffer.from(sealed.data, 'base64').includes('secret'));
  assert.deepEqual(unseal(key, 'tv 1', sealed), {password: 'secret'});
  assert.throws(() => unseal(key, 'tv 2', sealed));
  assert.throws(() => unseal(key, 'tv 1', {...sealed, data: 'AAAA'}));
});

/** The real gateway, on data and a port of its own. */
async function gateway(t, port) {
  const folder = mkdtempSync(join(tmpdir(), 'tivi-'));
  const file = join(folder, 'passerelle.json');
  const tvKey = Buffer.alloc(32, 7).toString('base64');
  writeFileSync(
    file,
    JSON.stringify({
      key: 'cle-de-la-page',
      revision: 1,
      settings: settings(source('a')),
      tvs: [{id: 'tv1', name: 'Fire TV', key: tvKey}],
    }),
  );
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL('server.mjs', import.meta.url))],
    {env: {...process.env, PORT: String(port), TIVI_DATA: file, NO_OPEN: '1'}},
  );
  t.after(() => {
    child.kill();
    rmSync(folder, {recursive: true});
  });
  await once(child.stdout, 'data');
  const url = `http://127.0.0.1:${port}`;
  const post = async (path, body, headers = {}) => {
    const reply = await fetch(url + path, {
      method: 'POST',
      headers: {'content-type': 'application/json', ...headers},
      body: JSON.stringify(body),
    });
    return {status: reply.status, ...(await reply.json())};
  };
  const {session} = await post('/tv/sync', {tv: 'tv1'});
  let count = 0;
  const sync = async (message, key = tvKey) => {
    const about = `tv1 ${session} ${++count}`;
    const reply = await post('/tv/sync', {
      tv: 'tv1',
      session,
      count,
      ...seal(key, `tv ${about}`, message),
    });
    return reply.iv ? unseal(tvKey, `gateway ${about}`, reply) : reply;
  };
  return {url, folder, post, sync, open: (code) => post('/open', {}, {'x-code': code})};
}

test('the page opens with a code shown on a paired TV, and only then', async (t) => {
  const {url, post, sync, open} = await gateway(t, 47801);
  assert.equal((await fetch(url)).status, 200);
  assert.equal((await post('/api/state', {})).status, 401);
  assert.equal((await open('000000')).status, 403, 'no code was asked for');
  assert.equal((await sync({revision: 1})).page, undefined);
  const stranger = await sync(
    {revision: 1, open: true},
    Buffer.alloc(32, 8).toString('base64'),
  );
  assert.equal(stranger.status, 400);

  const {page} = await sync({revision: 1, open: true});
  assert.match(page.code, /^\d{6}$/);
  const {key} = await open(page.code);
  assert.equal((await post('/api/state', {}, {'x-key': key})).revision, 1);
  assert.equal((await open(page.code)).status, 403, 'it works once');
});

test('a few wrong codes end the code', async (t) => {
  const {sync, open} = await gateway(t, 47802);
  const {page} = await sync({revision: 1, open: true});
  const wrong = page.code === '111111' ? '222222' : '111111';
  for (let n = 0; n < 5; n++) {
    const answer = await open(wrong);
    assert.equal(answer.status, 403);
    assert.equal(answer.key, undefined);
  }
  assert.equal((await open(page.code)).status, 403);
  const next = await sync({revision: 1, open: true});
  assert.equal((await open(next.page.code)).status, 200);
});

test('playlists added, changed and removed on the TV reach the gateway', async (t) => {
  const {post, sync} = await gateway(t, 47803);
  const names = async () =>
    (await post('/api/state', {}, {'x-key': 'cle-de-la-page'})).settings.sources
      .map(({name}) => name);
  let {revision} = await sync({
    revision: 1,
    settings: settings(source('a'), source('b')),
  });
  assert.deepEqual(await names(), ['a', 'b']);
  ({revision} = await sync({
    revision,
    settings: settings(source('a', {name: 'Salon'}), source('b')),
  }));
  assert.deepEqual(await names(), ['Salon', 'b']);
  ({revision} = await sync({revision, settings: settings(source('b'))}));
  assert.deepEqual(await names(), ['b']);
  // And back: removed on the page, it leaves the TV.
  await post('/api/source/delete', {id: 'b'}, {'x-key': 'cle-de-la-page'});
  const answer = await sync({revision});
  assert.deepEqual(answer.settings.sources, []);
});

/** A TV that asks to be paired; its code is the one it shows. */
async function asks(post) {
  const mine = pairingKeys();
  const {id, key} = await post('/tv/pair', {commitment: commitment(mine.publicKey)});
  // The six digits as the TV works them out: its key first, then the gateway's.
  const digits = createHash('sha256')
    .update('tivi code 2')
    .update(mine.publicKey)
    .update(Buffer.from(key, 'base64'))
    .digest()
    .readUInt32BE(0);
  const code = String(digits % 1_000_000).padStart(6, '0');
  const {status} = await post(`/tv/pair/${id}`, {key: mine.publicKey.toString('base64')});
  assert.equal(status, 'waiting');
  return {code, status: async () => (await post(`/tv/pair/${id}`, {})).status};
}
/** As a website that points its own name at this computer would ask. */
const fromElsewhere = (port, code) =>
  new Promise((resolve, reject) => {
    http
      .request(
        {port, host: '127.0.0.1', path: '/open', method: 'POST', headers: {host: `ailleurs.test:${port}`, 'x-code': code}},
        (reply) => {
          reply.resume();
          resolve(reply.statusCode);
        },
      )
      .on('error', reject)
      .end();
  });
const wrongFor = (...codes) => ['111111', '222222', '333333'].find((code) => !codes.includes(code));

test('the code of a new TV typed on the computer pairs it and opens the page', async (t) => {
  const {url, post, open} = await gateway(t, 47804);
  const tv = await asks(post);
  assert.equal((await post('/api/state', {})).status, 401, 'nothing before the code');
  assert.doesNotMatch(await (await fetch(url)).text(), /cle-de-la-page/);
  assert.equal(await fromElsewhere(47804, tv.code), 403, 'only from this computer');
  assert.equal(await tv.status(), 'waiting');
  const {key} = await open(tv.code);
  assert.equal(await tv.status(), 'accepted');
  assert.equal((await post('/api/state', {}, {'x-key': key})).tvs.length, 2);
  assert.equal((await open(tv.code)).status, 403, 'it works once');
});

test('a pairing code changes each time and ends after a few wrong ones', async (t) => {
  const {post, open} = await gateway(t, 47805);
  const [one, two] = [await asks(post), await asks(post)];
  assert.notEqual(one.code, two.code);
  for (let n = 0; n < 5; n++) {
    assert.equal((await open(wrongFor(one.code, two.code))).status, 403);
  }
  assert.equal((await open(one.code)).status, 403);
  assert.equal(await one.status(), 'refused');
});

test('the page says which version it comes from', async (t) => {
  const {url} = await gateway(t, 47806);
  const {release} = await (await fetch(`${url}/tv/hello`)).json();
  const reply = await fetch(url);
  assert.equal(reply.headers.get('cache-control'), 'no-store');
  const page = await reply.text();
  assert.match(page, new RegExp(`Passerelle tivi <small class="soft">${release}<`));
  assert.doesNotMatch(page, /\{\{VERSION/);
});

const film = (id, updated, seconds = 60) => ({
  item: {id, sourceId: 'a', kind: 'movie', title: id},
  seconds,
  duration: 6000,
  updated,
});
const keepsake = (...films) => ({
  favorites: films.map(({item}) => item),
  history: films,
  positions: Object.fromEntries(films.map((one) => [one.item.id, one])),
  verdicts: {},
  choices: {language: 'fr'},
  accounts: {a: 'x'},
});

test('favourites and history of a TV are kept, and given back when asked', async (t) => {
  const {sync, folder} = await gateway(t, 47829);
  assert.equal((await sync({revision: 1})).keeps, true);
  const mine = keepsake(film('f1', 10), film('f2', 20), film('f3', 30));
  const first = await sync({revision: 1, kept: mine, offers: true});
  assert.deepEqual(first.offers, [], 'nothing was kept before');

  // The app was removed and comes back empty: what it had is still offered.
  const back = await sync({revision: 1, kept: keepsake(), offers: true});
  assert.equal(back.offers.length, 1);
  assert.equal(back.offers[0].favorites, 3);
  assert.equal(back.offers[0].titles, 3);
  const {offers} = await sync({revision: 1, offers: true});
  assert.equal(offers.length, 1, 'the empty one hides nothing');
  const {kept} = await sync({revision: 1, restore: offers[0].id});
  assert.deepEqual(kept, mine);
  assert.equal(
    (await sync({revision: 1, restore: '../passerelle'})).kept,
    undefined,
  );

  const files = readdirSync(join(folder, 'sauvegardes'));
  assert.equal(files.length, 2);
  for (const name of files) {
    const {mode} = statSync(join(folder, 'sauvegardes', name));
    assert.equal(mode & 0o777, 0o600);
  }
});
