import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import http from 'node:http';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {accountText, exchangeAccounts, readAccount} from './account.mjs';
import {seal, unseal} from './secret.mjs';
import {cleanSettings, emptySettings} from './settings.mjs';

const now = new Date(2026, 11, 28, 10, 30).getTime();
const at = (days, hour = 12) => new Date(2026, 11, 28 + days, hour).getTime();
const one = {id: 'a', provider: 'xtream', url: 'http://a.test:80', username: 'u'};
const said = {status: 'Active', exp_date: String(at(74) / 1000), max_connections: '2', active_cons: '1'};

test('the page uses the words of the TV', () => {
  assert.deepEqual(accountText(readAccount(one, said, now), now), {
    line: 'Expire le 12 mars 2027 · 74 jours restants · 1 écran utilisé sur 2 · Actif',
    read: 'Relevé aujourd’hui à 10:30',
    warning: '',
  });
  const over = accountText(readAccount(one, {...said, exp_date: at(-1) / 1000}, now), now);
  assert.match(over.warning, /a expiré/);
  assert.match(accountText(readAccount(one, {...said, exp_date: at(2) / 1000}, now), now).warning, /dans 2 jours/);
  assert.equal(accountText(undefined).line, 'Infos pas encore relevées');
});

test('the newest reading wins on both sides, for the present login only', () => {
  const old = readAccount(one, said, at(-1));
  const fresh = readAccount(one, {...said, active_cons: '2'}, now);
  let {accounts, newer} = exchangeAccounts({a: fresh}, {a: old, gone: fresh}, [one]);
  assert.equal(accounts.a.used, 2);
  assert.equal(newer.a.at, now);
  assert.deepEqual(Object.keys(accounts), ['a']);
  ({accounts, newer} = exchangeAccounts({a: old}, {a: fresh}, [one]));
  assert.equal(accounts.a.at, now);
  assert.deepEqual(newer, {});
  assert.deepEqual(exchangeAccounts({a: old}, {}, [{...one, username: 'v'}]).accounts, {});
  assert.deepEqual(exchangeAccounts({a: 1}, {a: {who: 3}}, [one]).accounts, {});
});

test('the colour themes of the TV survive the gateway', () => {
  for (const theme of ['obsidian', 'cinema-amber', 'midnight', 'crimson', 'kanagawa', 'everforest']) {
    assert.equal(cleanSettings({preferences: {theme}}).preferences.theme, theme);
  }
});

/** A provider of its own, that counts what it is asked. */
async function provider(t) {
  const state = {asked: 0, status: 200, user: {...said, auth: 1}};
  const server = http.createServer((_, reply) => {
    state.asked++;
    setTimeout(() => reply.writeHead(state.status).end(JSON.stringify({user_info: state.user})), 50);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  return Object.assign(state, {url: `http://127.0.0.1:${server.address().port}`});
}
async function gateway(t, port, url) {
  const folder = mkdtempSync(join(tmpdir(), 'tivi-'));
  const file = join(folder, 'passerelle.json');
  const key = Buffer.alloc(32, 7).toString('base64');
  const source = {id: 'a', name: 'Démo', provider: 'xtream', url, username: 'u', password: 'motsecret'};
  writeFileSync(file, JSON.stringify({
    key: 'cle', revision: 1, settings: {...emptySettings(), sources: [source], activeId: 'a'},
    tvs: [{id: 'tv1', name: 'Fire TV', key, paired: now}, {id: 'tv2', name: 'Fire TV', key}],
  }));
  const child = spawn(process.execPath, [fileURLToPath(new URL('server.mjs', import.meta.url))],
    {env: {...process.env, PORT: String(port), TIVI_DATA: file, NO_OPEN: '1'}});
  t.after(() => { child.kill(); rmSync(folder, {recursive: true}); });
  await once(child.stdout, 'data');
  const post = async (path, body) => {
    const reply = await fetch(`http://127.0.0.1:${port}${path}`, {method: 'POST', headers: {'content-type': 'application/json', 'x-key': 'cle'}, body: JSON.stringify(body)});
    return {status: reply.status, ...(await reply.json())};
  };
  const {session} = await post('/tv/sync', {tv: 'tv1'});
  let count = 0;
  const sync = async (message) => {
    const about = `tv1 ${session} ${++count}`;
    return unseal(key, `gateway ${about}`, await post('/tv/sync', {tv: 'tv1', session, count, ...seal(key, `tv ${about}`, message)}));
  };
  return {post, sync, source};
}

test('one reading for the TV and the page; « Actualiser » asks once', async (t) => {
  const server = await provider(t);
  const {post, sync, source} = await gateway(t, 47821, server.url);
  // Read by the TV: the page shows it and asks for nothing.
  const read = readAccount(source, said, Date.now() - 1000);
  assert.deepEqual((await sync({revision: 1, accounts: {a: read}})).accounts, {});
  assert.match((await post('/api/state', {})).accounts.a.line, /1 écran utilisé sur 2 · Actif$/);
  assert.equal(server.asked, 0);
  // Read by the page, pressed three times: one request, and the TV gets it.
  server.user.active_cons = '2';
  await Promise.all([1, 2, 3].map(() => post('/api/source/account', {id: 'a'})));
  assert.equal(server.asked, 1);
  assert.equal((await sync({revision: 1, accounts: {a: read}})).accounts.a.used, 2);
  // Refused: the last reading stays, the password is not blamed.
  server.status = 403;
  const {accounts, revision} = await post('/api/source/account', {id: 'a'});
  assert.equal(server.asked, 2);
  assert.match(accounts.a.line, /2 écrans utilisés sur 2/);
  assert.match(accounts.a.read, /peut-être bloquée/);
  assert.equal(revision, 1, 'the settings did not change');
  const {error} = await post('/api/source/check', {source: {...source, password: ''}});
  assert.match(error, /403.*peut-être bloquée/);
  assert.doesNotMatch(error, /identifiants|mot de passe|motsecret/);
  server.status = 401;
  assert.match((await post('/api/source/check', {source})).error, /identifiants/);
  // An older TV sends no reading and hears of none.
  assert.equal((await sync({revision: 1})).accounts, undefined);
});

test('a TV gets a name of its own, and can be removed', async (t) => {
  const {post, sync} = await gateway(t, 47822, 'http://a.test:80');
  let {tvs} = await post('/api/tv/rename', {id: 'tv1', name: '  Salon '});
  assert.deepEqual(tvs.map(({name}) => name), ['Salon', 'Fire TV']);
  assert.equal(tvs[0].paired, now);
  ({tvs} = await post('/api/tv/rename', {id: 'tv2', name: 'Salon'}));
  assert.equal(tvs[1].name, 'Salon 2');
  assert.equal((await post('/api/tv/rename', {id: 'tv2', name: ' '})).status, 400);
  assert.equal((await sync({revision: 1})).revision, 1, 'its pairing goes on');
  ({tvs} = await post('/api/tv/delete', {id: 'tv2'}));
  assert.deepEqual(tvs.map(({id}) => id), ['tv1']);
});
