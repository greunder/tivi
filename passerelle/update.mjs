// Installs the version published on GitHub on a Fire TV, with the project's own install.sh.
import {spawn} from 'node:child_process';
import {mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {homedir, tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

/** The version this gateway came with; the same as in manifest.toml. */
export const VERSION = '1.2.4';
/** The build it came with, as in manifest.toml: install.sh never puts an older gateway over it. */
export const BUILD = 72;

const RELEASE =
  process.env.TIVI_VERSION_URL ||
  'https://api.github.com/repos/greunder/tivi/releases/latest';
const SCRIPT =
  process.env.TIVI_SCRIPT_URL ||
  'https://raw.githubusercontent.com/greunder/tivi/{tag}/install.sh';
const FILES = 'https://github.com/greunder/tivi/releases/download/';
const CHECK_MS = 60 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;
const LIMIT_MS = 15 * 60 * 1000;
/** Where install.sh puts the gateway: only that copy is replaced. */
const HOME_COPY = join(homedir(), 'tivi', 'passerelle');
/** The same folder can be reached by two paths, through a link. */
const real = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};
const HERE = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '');

/** Above zero when `a` is newer than `b`. */
export function compare(a, b) {
  const [left, right] = [a, b].map((version) => version.split('.').map(Number));
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

/** An address of the local network, or an empty text to search for the TV. */
export function tvAddress(value) {
  const text = String(value ?? '')
    .trim()
    .replace(/:5555$/, '');
  if (!text) {
    return '';
  }
  const parts = text.split('.');
  const valid =
    parts.length === 4 &&
    parts.every((part) => /^(0|[1-9]\d{0,2})$/.test(part) && part < 256) &&
    /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(text);
  if (!valid) {
    throw new Error(
      'Cette adresse n’est pas celle d’un réseau local. Exemple : 192.168.1.20',
    );
  }
  return text;
}

/** The words of install.sh, without colours and split in lines. */
export const readable = (text) =>
  text
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[[\d;]*m/g, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

/** Says plainly what the usual refusals mean. */
export function explain(lines) {
  const text = lines.join('\n');
  if (/version decrease/i.test(text)) {
    return 'Cette Fire TV a déjà une version plus récente. Elle n’a pas été changée ; rouvrez tivi sur la télé.';
  }
  if (/Plusieurs Fire TV/.test(text)) {
    return 'Plusieurs Fire TV répondent : indiquez l’adresse de celle à mettre à jour.';
  }
  if (/Aucune Fire TV prête/.test(text)) {
    return 'Fire TV introuvable. Vérifiez qu’elle est allumée, sur le même réseau, avec Connection Mode sur TCP/IP.';
  }
  const at = lines.findIndex((line) => line.startsWith('✗'));
  return at < 0
    ? 'L’installation s’est arrêtée avant la fin.'
    : lines.slice(at).join(' ').slice(1, 400).trim();
}

export function createUpdater({done = () => {}} = {}) {
  let latest = '';
  let checked = 0;
  let checking;
  let problem = '';
  let job = {status: 'idle', lines: [], message: ''};

  async function check(force = false) {
    const age = Date.now() - checked;
    if (!force && age < (problem ? RETRY_MS : CHECK_MS)) {
      return;
    }
    checking ??= (async () => {
      try {
        const reply = await fetch(RELEASE, {
          headers: {accept: 'application/vnd.github+json'},
          signal: AbortSignal.timeout(10000),
        });
        const {tag_name: tag} = reply.ok ? await reply.json() : {};
        const found = /^v(\d+\.\d+\.\d+)$/.exec(tag)?.[1];
        if (!found) {
          throw new Error('no version');
        }
        latest = found;
        problem = '';
      } catch {
        problem = 'GitHub ne répond pas pour l’instant.';
      } finally {
        checked = Date.now();
        checking = undefined;
      }
    })();
    await checking;
  }

  async function run(address) {
    const folder = mkdtempSync(join(tmpdir(), 'tivi-'));
    const version = latest;
    let failure = '';
    try {
      const reply = await fetch(SCRIPT.replace('{tag}', `v${version}`), {
        signal: AbortSignal.timeout(30000),
      });
      const script = reply.ok ? await reply.text() : '';
      if (!script.startsWith('#!')) {
        throw new Error('Le programme d’installation n’a pas pu être téléchargé.');
      }
      const file = join(folder, 'install.sh');
      writeFileSync(file, script, {mode: 0o700});
      const args = [file];
      if (address) {
        args.push('--tv', address);
      }
      if (real(HERE) !== real(HOME_COPY)) {
        args.push('--sans-passerelle');
      }
      const code = await new Promise((resolve, reject) => {
        // Its own session: without a terminal, the script never waits for an answer.
        const child = spawn('bash', args, {
          detached: true,
          stdio: ['ignore', 'pipe', 'pipe'],
          env: {
            ...process.env,
            TIVI_DEPOT: process.env.TIVI_DEPOT || `${FILES}v${version}`,
            TIVI_SANS_QUESTION: '1',
          },
        });
        const stop = () => {
          try {
            process.kill(-child.pid);
          } catch {}
        };
        const timer = setTimeout(stop, LIMIT_MS);
        process.once('exit', stop);
        const hear = (data) =>
          job.lines.push(...readable(data.toString('utf8')));
        child.stdout.on('data', hear);
        child.stderr.on('data', hear);
        child.on('error', reject);
        child.on('close', (result) => {
          clearTimeout(timer);
          process.off('exit', stop);
          resolve(result);
        });
      });
      if (code !== 0) {
        failure = explain(job.lines);
      }
    } catch (error) {
      failure = error.message;
    } finally {
      rmSync(folder, {recursive: true, force: true});
    }
    job = failure
      ? {...job, status: 'failed', message: failure}
      : {
          ...job,
          status: 'done',
          message: `tivi ${version} est installé et s’ouvre sur la télé.`,
        };
    if (!failure) {
      done(version);
    }
  }

  return {
    check,
    view: () => ({
      version: VERSION,
      latest,
      problem,
      older: !!latest && compare(latest, VERSION) < 0,
      supported: process.platform !== 'win32',
      ...job,
      lines: job.lines.slice(-40),
    }),
    async start(value) {
      const address = tvAddress(value);
      if (job.status === 'running') {
        throw new Error('Une mise à jour est déjà en cours.');
      }
      if (process.platform === 'win32') {
        throw new Error('Les outils d’Amazon n’existent que pour macOS et Linux.');
      }
      // Taken before any wait: two clicks never start two installations.
      job = {status: 'running', lines: [], message: ''};
      await check(true);
      const refusal =
        problem ||
        (compare(latest, VERSION) < 0
          ? `GitHub propose la ${latest}, plus ancienne que la ${VERSION} installée ici.`
          : '');
      if (refusal) {
        job = {status: 'failed', lines: [], message: refusal};
        throw new Error(refusal);
      }
      void run(address);
    },
  };
}

/** What the files of this gateway hold now, to notice their replacement. */
export const fingerprint = () =>
  ['server.mjs', 'actions.mjs', 'lists.mjs', 'page.html', 'update.mjs', 'settings.mjs', 'provider.mjs', 'secret.mjs', 'keepsake.mjs', 'account.mjs']
    .map((name) => {
      try {
        return readFileSync(join(HERE, name), 'utf8');
      } catch {
        return '';
      }
    })
    .join('\0');
