import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {compare, explain, readable, tvAddress, BUILD, VERSION} from './update.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('the gateway has the version of the app', () => {
  const manifest = readFileSync(join(ROOT, 'manifest.toml'), 'utf8');
  assert.equal(/^version = "(.*)"/m.exec(manifest)[1], VERSION);
  assert.equal(Number(/^build-number = (\d+)/m.exec(manifest)[1]), BUILD);
});

test('versions are compared as numbers', () => {
  assert.ok(compare('1.10.0', '1.9.9') > 0);
  assert.ok(compare('1.0.0', '1.2.0') < 0);
  assert.equal(compare('1.2.0', '1.2.0'), 0);
});

test('only an address of the local network is taken', () => {
  assert.equal(tvAddress(' 192.168.1.20:5555 '), '192.168.1.20');
  assert.equal(tvAddress(''), '');
  for (const bad of ['8.8.8.8', '192.168.1', '192.168.1.300', '--aide', '10.0.0.1; ls', '$(id)']) {
    assert.throws(() => tvAddress(bad), bad);
  }
});

test('refusals are said plainly', () => {
  assert.match(
    explain(['✗ La Fire TV a refusé l’installation :', 'error (Package version decrease)']),
    /déjà une version plus récente/,
  );
  assert.equal(explain(['✗ Code refusé.', 'Réessayez.']), 'Code refusé. Réessayez.');
  assert.deepEqual(readable('\x1b[1;35m▸ 1/5  Outils\x1b[0m\n\n'), ['▸ 1/5  Outils']);
});

/** A gateway as installed, a pretend GitHub and pretend Amazon tools. */
async function scene(t, port, {tag, tool}) {
  const home = mkdtempSync(join(tmpdir(), 'tivi-maj-'));
  const own = join(home, 'tivi', 'passerelle');
  const log = join(home, 'vega.log');
  const files = {'tivi_armv7.vpkg': Buffer.from('paquet')};
  cpSync(join(ROOT, 'passerelle'), own, {recursive: true});
  // The published gateway differs, so this one has to restart.
  const next = join(home, 'next', 'passerelle');
  cpSync(own, next, {recursive: true});
  appendFileSync(join(next, 'server.mjs'), "\nconsole.log('NOUVELLE');\n");
  execFileSync('tar', ['-czf', join(home, 'p.tgz'), '-C', join(home, 'next'), 'passerelle']);
  files['passerelle.tar.gz'] = readFileSync(join(home, 'p.tgz'));
  const sums = Object.entries(files)
    .map(([name, data]) => `${createHash('sha256').update(data).digest('hex')}  ${name}\n`)
    .join('');
  mkdirSync(join(home, 'vega', 'bin'), {recursive: true});
  writeFileSync(
    join(home, 'vega', 'bin', 'vega'),
    `#!/bin/bash\necho "$*" >>'${log}'\n${tool}`,
    {mode: 0o755},
  );
  // install.sh opens the gateway it installed: never for real from here.
  writeFileSync(join(home, 'vega', 'bin', 'open'), `#!/bin/bash\necho "open $*" >>'${log}'\n`, {mode: 0o755});
  const github = http.createServer((request, response) => {
    const name = request.url.slice(1);
    if (name === 'latest') return response.end(JSON.stringify({tag_name: tag}));
    if (name === `${tag}/install.sh`) return response.end(readFileSync(join(ROOT, 'install.sh')));
    if (name === 'SHA256SUMS') return response.end(sums);
    if (files[name]) return response.end(files[name]);
    response.writeHead(404).end();
  });
  github.listen(0, '127.0.0.1');
  await once(github, 'listening');
  const web = `http://127.0.0.1:${github.address().port}`;
  const data = join(home, 'data.json');
  const child = spawn(process.execPath, [join(own, 'server.mjs')], {
    env: {
      ...process.env,
      HOME: home,
      PORT: String(port),
      NO_OPEN: '1',
      TIVI_DATA: data,
      TIVI_VERSION_URL: `${web}/latest`,
      TIVI_SCRIPT_URL: `${web}/{tag}/install.sh`,
      TIVI_DEPOT: web,
    },
  });
  let said = '';
  child.stdout.on('data', (part) => (said += part));
  t.after(async () => {
    child.kill();
    github.close();
    await pause(300);
    rmSync(home, {recursive: true, force: true});
  });
  await once(child.stdout, 'data');
  const {key} = JSON.parse(readFileSync(data, 'utf8'));
  const api = async (name, sent = {}) => {
    const reply = await fetch(`http://127.0.0.1:${port}/api/${name}`, {
      method: 'POST',
      headers: {'x-key': key, 'content-type': 'application/json'},
      body: JSON.stringify(sent),
    });
    return {code: reply.status, ...(await reply.json())};
  };
  const ended = async () => {
    for (;;) {
      const {update} = await api('state');
      if (update.status !== 'running') return update;
      await pause(100);
    }
  };
  return {api, ended, log: () => readFileSync(log, 'utf8'), said: () => said, own};
}

const FINE = `case "$*" in
*"device info"*) echo '{"os":"vega","architecture":"armv7"}';;
*installed-apps*) grep -o 'APP=.*' '${join(ROOT, 'install.sh')}' | head -1;;
esac`;
const OLD = `case "$*" in
*"device info"*) echo '{"os":"vega","architecture":"armv7"}';;
*install-app*) echo "error (Package version decrease)";;
esac`;

test('one click installs the new version, then the new gateway takes over', async (t) => {
  const s = await scene(t, 47811, {tag: 'v9.0.0', tool: FINE});
  assert.equal((await s.api('update', {address: '$(id)'})).code, 400);
  await s.api('update/check');
  assert.equal((await s.api('state')).update.latest, '9.0.0');
  const [first, second] = await Promise.all([
    s.api('update', {address: '192.168.1.20'}),
    s.api('update', {address: '192.168.1.20'}),
  ]);
  assert.deepEqual([first.code, second.code].sort(), [200, 400]);
  const update = await s.ended();
  assert.equal(update.status, 'done', update.message);
  assert.match(s.log(), /install-app --device 192\.168\.1\.20:5555 --packagePath \S+tivi_armv7\.vpkg/);
  assert.equal(s.log().match(/install-app/g).length, 1);
  await pause(9500);
  assert.match(s.said(), /NOUVELLE/);
  assert.equal((await s.api('state')).code, 200);
});

test('a TV that is already newer is left alone, and it is said', async (t) => {
  const s = await scene(t, 47812, {tag: 'v9.0.0', tool: OLD});
  await s.api('update', {address: '192.168.1.20'});
  const update = await s.ended();
  assert.equal(update.status, 'failed');
  assert.match(update.message, /déjà une version plus récente/);
});

const INSTALLED = (build) => `case "$*" in
*"device info"*) echo '{"os":"vega","architecture":"armv7"}';;
*"vpt info"*) echo 'Tivi com.example.tivi v9.0.0 b20 1';;
*"vpm info"*) printf 'version:      9.0.0\\nbuild number: ${build}\\n';;
*installed-apps*) echo com.example.tivi.main;;
esac`;

test('the same build is not installed twice', async (t) => {
  const s = await scene(t, 47818, {tag: 'v9.0.0', tool: INSTALLED(20)});
  await s.api('update', {address: '192.168.1.20'});
  assert.equal((await s.ended()).status, 'done');
  assert.doesNotMatch(s.log(), /install-app|uninstall/);
});

test('an older build is replaced in place', async (t) => {
  const s = await scene(t, 47819, {tag: 'v9.0.0', tool: INSTALLED(19)});
  await s.api('update', {address: '192.168.1.20'});
  assert.equal((await s.ended()).status, 'done');
  assert.match(s.log(), /install-app/);
  assert.doesNotMatch(s.log(), /uninstall/);
});

test('an app that is newer on the TV is never replaced nor removed', async (t) => {
  const s = await scene(t, 47817, {tag: 'v9.0.0', tool: INSTALLED(21)});
  await s.api('update', {address: '192.168.1.20'});
  const update = await s.ended();
  assert.equal(update.status, 'failed');
  assert.match(update.message, /plus récente/);
  assert.doesNotMatch(s.log(), /install-app|uninstall/);
});

test('an older version on GitHub is never installed', async (t) => {
  const s = await scene(t, 47813, {tag: 'v1.0.0', tool: FINE});
  const {code, error} = await s.api('update', {address: '192.168.1.20'});
  assert.equal(code, 400);
  assert.match(error, /plus ancienne/);
  assert.throws(() => s.log());
});

test('a TV that does not answer ends the update without a question', async (t) => {
  const s = await scene(t, 47814, {tag: 'v9.0.0', tool: 'exit 0'});
  await s.api('update', {address: '192.168.1.20'});
  const update = await s.ended();
  assert.equal(update.status, 'failed');
  assert.match(update.message, /introuvable/);
});

test('opened twice, the gateway says what to do', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'tivi-deux-'));
  const run = (port) =>
    spawn(process.execPath, [join(ROOT, 'passerelle', 'server.mjs')], {
      env: {...process.env, PORT: String(port), NO_OPEN: '1', TIVI_DATA: join(home, 'data.json')},
    });
  const second = async (port) => {
    const child = run(port);
    let said = '';
    child.stdout.on('data', (part) => (said += part));
    const [code] = await once(child, 'exit');
    return {code, said};
  };
  const first = run(47815);
  let answer = 'autre chose';
  const other = http.createServer((_, response) => response.end(answer));
  other.listen(47816);
  t.after(() => {
    first.kill();
    other.close();
    rmSync(home, {recursive: true, force: true});
  });
  await once(first.stdout, 'data');
  assert.deepEqual(await second(47815), {
    code: 0,
    said: 'La passerelle est déjà ouverte : sa page s’affiche.\n',
  });
  assert.match((await second(47816)).said, /^Un autre programme utilise le port 47816/);
  answer = '{"service":"tivi-passerelle","version":2}';
  const old = await second(47816);
  assert.equal(old.code, 1);
  assert.match(old.said, /Une autre version de la passerelle est restée ouverte/);
});

test('la passerelle, le paquet et le projet ont la même version', async () => {
  const lire = (fichier) => readFileSync(new URL(`../${fichier}`, import.meta.url), 'utf8');
  const {VERSION} = await import('./update.mjs');
  assert.equal(/^version = "(.*)"/m.exec(lire('manifest.toml'))[1], VERSION);
  assert.equal(JSON.parse(lire('package.json')).version, VERSION);
});

test('l’app affiche la version et le build de manifest.toml, et celle d’IPTVnator', () => {
  const lire = (fichier) => readFileSync(new URL(`../${fichier}`, import.meta.url), 'utf8');
  const manifeste = lire('manifest.toml');
  const [, version] = /^version = "(.*)"/m.exec(manifeste);
  const [, build] = /^build-number = (\d+)/m.exec(manifeste);
  const dossier = new URL('../assets/assets/', import.meta.url);
  const code = readdirSync(dossier)
    .filter((nom) => nom.endsWith('.js'))
    .map((nom) => readFileSync(new URL(nom, dossier), 'utf8'))
    .join('');
  const [, affichee, son] = /tivi: ?\{ ?version: ?["'`]([\d.]+)["'`], ?build: ?["'`](\d+)["'`]/.exec(code) ?? [];
  assert.deepEqual([affichee, son], [version, build], 'lancez web/build.sh');
  const [, origine] = /releaseVersion: ?["'`]([\d.]+)["'`]/.exec(code) ?? [];
  assert.equal(origine, lire('web/UPSTREAM-VERSION').trim());
});
