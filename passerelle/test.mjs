import assert from 'node:assert/strict';
import test from 'node:test';
import {isHeading, parsePlaylist} from './provider.mjs';
import {agree, pairingKeys, seal, unseal} from './secret.mjs';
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
