// Passerelle web de tivi : node passerelle/server.mjs
import {spawn} from 'node:child_process';
import {
  createHash,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import {homedir, networkInterfaces} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {keepsakes} from './keepsake.mjs';
import {categories, channels, check, checkTmdb, titles} from './provider.mjs';
import {agree, commitment, pairingKeys, seal, unseal} from './secret.mjs';
import {
  changeHidden,
  cleanSettings,
  cleanSource,
  emptySettings,
  exchange,
  KINDS,
  masked,
} from './settings.mjs';
import {createUpdater, fingerprint, VERSION} from './update.mjs';

const PORT = Number(process.env.PORT) || 4780;
const FILE = resolve(
  process.env.TIVI_DATA || join(homedir(), '.tivi', 'passerelle.json'),
);
/** Full path: the folder it was opened from may be replaced meanwhile. */
const OWN = fileURLToPath(import.meta.url);
const PAGE = readFileSync(new URL('page.html', import.meta.url), 'utf8').replace(
  /\{\{VERSION\}\}/g,
  VERSION,
);
/** A pairing code lasts this long, for a few tries. */
const PAIRING_MS = 5 * 60 * 1000;
const PAIRING_TRIES = 5;
/** A code shown on a paired TV opens the page this long. */
const OPENING_MS = 10 * 60 * 1000;
const OPENING_TRIES = 5;

const secret = () => randomBytes(24).toString('base64url');
const hash = (value) =>
  createHash('sha256').update(String(value)).digest('hex');
const equal = (a, b) =>
  timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)));

function load() {
  let saved;
  try {
    saved = readFileSync(FILE, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
    return {key: secret(), revision: 0, settings: emptySettings(), tvs: []};
  }
  // A damaged file stops the start: it is never replaced by an empty one.
  const state = JSON.parse(saved);
  return {
    ...state,
    settings: cleanSettings(state.settings),
    // Before 1.1.0 a TV had no key of its own: it has to be paired again.
    tvs: (state.tvs ?? []).filter(({key}) => key),
  };
}
let state = load();
/** Holds passwords: only this user may read it, and it is never half written. */
function save(next) {
  mkdirSync(dirname(FILE), {recursive: true, mode: 0o700});
  writeFileSync(`${FILE}.new`, JSON.stringify(next, null, 2), {mode: 0o600});
  chmodSync(`${FILE}.new`, 0o600);
  renameSync(`${FILE}.new`, FILE);
  state = next;
}
save(state);

const kept = keepsakes(join(dirname(FILE), 'sauvegardes'));

/** TVs waiting to be accepted; kept in memory only. */
const requests = new Map();
function waiting() {
  requests.forEach((request, id) => {
    if (Date.now() - request.at > PAIRING_MS) {
      requests.delete(id);
    }
  });
  return requests;
}
/** When each TV was last heard; not worth a write every ten seconds. */
const seen = new Map();
/** Where each TV spoke from: the address its updates are sent to. */
const places = new Map();
/** A message is accepted once: its number grows, and is tied to this start. */
const session = secret();
const counted = new Map();

/** The address at home, before those of a VPN or of virtual machines. */
const lan = () => {
  const addresses = Object.values(networkInterfaces())
    .flat()
    .filter((entry) => entry.family === 'IPv4' && !entry.internal)
    .map(({address}) => address);
  return (
    addresses.find((address) => address.startsWith('192.168.')) ??
    addresses.find((address) =>
      /^(10|172\.(1[6-9]|2\d|3[01]))\./.test(address),
    ) ??
    addresses[0] ??
    '127.0.0.1'
  );
};

/** The one code that opens the page now; kept in memory only. */
let opening;
/** Only a paired TV gets one, in a sealed answer. */
function openingCode() {
  opening = {
    code: String(randomInt(1e6)).padStart(6, '0'),
    until: Date.now() + OPENING_MS,
    tries: OPENING_TRIES,
  };
  return {code: opening.code, lasts: OPENING_MS};
}
const ownAddresses = () => [
  '127.0.0.1',
  '::1',
  ...Object.values(networkInterfaces())
    .flat()
    .map(({address}) => address),
];
/**
 * Asked from this very computer. The name in the address counts too: a
 * website that points its own name here is not the page of the gateway.
 */
function fromHere(request) {
  const own = ownAddresses();
  const from = String(request.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
  const asked = String(request.headers.host ?? '').replace(/:\d+$/, '');
  return own.includes(from) && ['localhost', ...own].includes(asked);
}
/** Takes a TV in: its code was typed, or compared, on this computer. */
function acceptTv(id, asked) {
  save({
    ...state,
    tvs: [
      ...state.tvs,
      {id, name: asked.name, key: asked.key, paired: Date.now()},
    ],
  });
  asked.status = 'accepted';
}
/**
 * The code of a TV that asks to be paired, typed on this computer. Never from
 * elsewhere: any device at home can ask, and it knows the code of its own.
 */
function pairWith(code) {
  const asking = [...waiting()].filter(([, {status}]) => status === 'waiting');
  const right = asking.filter(([, asked]) => equal(code, asked.code));
  if (right.length === 1) {
    acceptTv(...right[0]);
    return true;
  }
  asking.forEach(([id, asked]) => {
    asked.tries = (asked.tries ?? PAIRING_TRIES) - 1;
    if (asked.tries <= 0) {
      requests.delete(id);
    }
  });
  return false;
}
/** The page's key for the right code. A few wrong ones end the code. */
function openWith(typed, here) {
  const code = String(typed).replace(/\s/g, '');
  if (here && pairWith(code)) {
    return {key: state.key};
  }
  if (!opening || Date.now() > opening.until) {
    opening = undefined;
    throw new Refusal(
      403,
      here
        ? 'Ce code n’est pas valable. Affichez-en un nouveau sur la télé.'
        : 'Ce code n’est pas valable ici. Affichez-en un nouveau sur la télé. Pour associer une télé, ouvrez cette page sur l’ordinateur où la passerelle est ouverte.',
    );
  }
  if (!equal(code, opening.code)) {
    if (--opening.tries <= 0) {
      opening = undefined;
    }
    throw new Refusal(403, 'Ce n’est pas le code affiché sur la télé.');
  }
  return {key: state.key};
}

class Refusal extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
async function body(request) {
  const parts = [];
  let size = 0;
  for await (const part of request) {
    size += part.length;
    if (size > 4 * 1024 * 1024) {
      throw new Refusal(413, 'Demande trop grande.');
    }
    parts.push(part);
  }
  try {
    return Object(JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'));
  } catch {
    throw new Refusal(400, 'Demande illisible.');
  }
}

/** What a TV may ask. */
async function forTv(path, request) {
  if (path === '/tv/hello') {
    return {service: 'tivi-passerelle', version: 2, release: VERSION};
  }
  if (request.method !== 'POST') {
    throw new Refusal(404, 'Introuvable.');
  }
  const sent = await body(request);
  if (path === '/tv/pair') {
    if (!/^[\w+/]{43}=$/.test(sent.commitment)) {
      throw new Refusal(426, 'Mettez tivi à jour sur la télé.');
    }
    if (waiting().size >= 5) {
      throw new Refusal(429, 'Trop de demandes.');
    }
    const id = secret();
    const {own, publicKey} = pairingKeys();
    requests.set(id, {
      own,
      commitment: sent.commitment,
      name: String(sent.name ?? 'Fire TV').slice(0, 60),
      status: 'opening',
      at: Date.now(),
    });
    return {id, key: publicKey.toString('base64')};
  }
  if (path.startsWith('/tv/pair/')) {
    const id = path.slice('/tv/pair/'.length);
    const asked = waiting().get(id);
    if (!asked) {
      return {status: 'refused'};
    }
    if (asked.status === 'opening') {
      const key = Buffer.from(String(sent.key ?? ''), 'base64');
      // The TV must show the key it committed to, not one chosen since.
      if (!equal(commitment(key), asked.commitment)) {
        requests.delete(id);
        return {status: 'refused'};
      }
      Object.assign(asked, agree(asked.own, key), {status: 'waiting'});
    }
    return {status: asked.status};
  }
  if (path === '/tv/sync') {
    const tv = state.tvs.find(({id}) => id === sent.tv);
    if (!tv) {
      throw new Refusal(401, 'Télé inconnue.');
    }
    if (sent.session !== session) {
      return {session};
    }
    const about = `${tv.id} ${session} ${sent.count}`;
    let message;
    try {
      message = unseal(tv.key, `tv ${about}`, sent);
    } catch {
      throw new Refusal(400, 'Message illisible.');
    }
    if (!(sent.count > (counted.get(tv.id) ?? 0))) {
      throw new Refusal(409, 'Message déjà reçu.');
    }
    counted.set(tv.id, sent.count);
    seen.set(tv.id, Date.now());
    places.set(
      tv.id,
      String(request.socket.remoteAddress ?? '').replace(/^::ffff:/, ''),
    );
    const {state: next, answer} = exchange(
      state,
      Number(message.revision) || 0,
      message.settings,
    );
    if (next.revision !== state.revision) {
      save(next);
    }
    // Read first: what this TV sends must not hide what it had before.
    const offers = message.offers ? kept.offers() : undefined;
    const restored = message.restore ? kept.get(message.restore) : undefined;
    if (message.kept) {
      kept.keep(tv, message.kept);
    }
    return {
      session,
      ...seal(tv.key, `gateway ${about}`, {
        ...answer,
        keeps: true,
        ...(offers ? {offers} : {}),
        ...(restored ? {kept: restored} : {}),
        ...(message.open ? {page: openingCode()} : {}),
      }),
    };
  }
  throw new Refusal(404, 'Introuvable.');
}

const change = (settings) =>
  save({...state, revision: state.revision + 1, settings});
const sourceOf = (id) => {
  const source = state.settings.sources.find((other) => other.id === id);
  if (!source) {
    throw new Refusal(404, 'Cette source n’existe plus.');
  }
  return source;
};
/** An empty password means: the one already saved. */
const complete = (sent) => {
  const kept = state.settings.sources.find(({id}) => id === sent?.id);
  return cleanSource({
    ...sent,
    password: sent?.password || kept?.password,
    hidden: kept?.hidden,
  });
};
const kindOf = (value) => {
  if (!KINDS.includes(value)) {
    throw new Refusal(400, 'Demande illisible.');
  }
  return value;
};

const started = fingerprint();
const updater = createUpdater({
  done() {
    // Its own files were replaced too: the new ones take over.
    if (fingerprint() !== started) {
      setTimeout(restart, 8000);
    }
  },
});

/** What the page may ask. */
const actions = {
  async source(sent) {
    const source = complete(sent.source);
    const {settings} = state;
    const at = settings.sources.findIndex(({id}) => id === source.id);
    const sources = [...settings.sources];
    sources.splice(at < 0 ? sources.length : at, at < 0 ? 0 : 1, source);
    change({...settings, sources, activeId: settings.activeId || source.id});
  },
  async 'source/check'(sent) {
    return check(complete(sent.source));
  },
  async 'source/delete'({id}) {
    sourceOf(id);
    const {settings} = state;
    const sources = settings.sources.filter((source) => source.id !== id);
    change({
      ...settings,
      sources,
      activeId:
        settings.activeId === id ? sources[0]?.id ?? '' : settings.activeId,
    });
  },
  async active({id}) {
    change({...state.settings, activeId: sourceOf(id).id});
  },
  async categories({id, kind}) {
    return {categories: await categories(sourceOf(id), kindOf(kind))};
  },
  async titles({id, kind, category}) {
    return titles(sourceOf(id), kindOf(kind), String(category));
  },
  async channels({id}) {
    return {channels: await channels(sourceOf(id))};
  },
  /** `part` is a kind of category, or "channels". */
  async hidden({id, part, remove, restore}) {
    const source = sourceOf(id);
    if (part !== 'channels') {
      kindOf(part);
    }
    const list = (value) => (Array.isArray(value) ? value : []);
    const next = changeHidden(source, part, list(remove), list(restore));
    change({
      ...state.settings,
      sources: state.settings.sources.map((other) =>
        other === source ? next : other,
      ),
    });
  },
  async tmdb({enabled, language, key}) {
    const apiKey = String(key ?? '').trim() || state.settings.tmdb.apiKey;
    if (enabled && !apiKey) {
      throw new Refusal(400, 'Collez d’abord votre clé ou votre jeton TMDB.');
    }
    if (apiKey && key) {
      await checkTmdb(apiKey);
    }
    change(
      cleanSettings({...state.settings, tmdb: {enabled, language, apiKey}}),
    );
  },
  async preferences({preferences}) {
    change(
      cleanSettings({
        ...state.settings,
        preferences: {...state.settings.preferences, ...preferences},
      }),
    );
  },
  async pair({id, accept}) {
    const asked = waiting().get(id);
    if (!asked || asked.status !== 'waiting') {
      throw new Refusal(404, 'Cette demande a expiré.');
    }
    if (accept) {
      acceptTv(id, asked);
    } else {
      asked.status = 'refused';
    }
  },
  async 'tv/delete'({id}) {
    save({...state, tvs: state.tvs.filter((tv) => tv.id !== id)});
  },
  async update({address}) {
    try {
      await updater.start(address);
    } catch (error) {
      throw new Refusal(400, error.message);
    }
  },
  async 'update/check'() {
    await updater.check(true);
  },
  async state() {
    void updater.check();
  },
};
const view = () => ({
  settings: masked(state.settings),
  revision: state.revision,
  tvs: state.tvs.map(({id, name}) => ({
    id,
    name,
    seen: seen.get(id) ?? 0,
    address: places.get(id) ?? '',
  })),
  requests: [...waiting()]
    .filter(([, {status}]) => status === 'waiting')
    .map(([id, {name, code}]) => ({id, name, code})),
  address: `http://${lan()}:${PORT}/#${state.key}`,
  update: updater.view(),
});

const server = http.createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  const tv = path.startsWith('/tv/');
  const send = (status, value) =>
    response
      .writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        // The TV's page has no address of its own; its key protects it.
        ...(tv ? {'access-control-allow-origin': '*'} : {}),
      })
      .end(JSON.stringify(value));
  try {
    if (tv && request.method === 'OPTIONS') {
      response
        .writeHead(204, {
          'access-control-allow-origin': '*',
          'access-control-allow-headers':
            'content-type, x-vega-stream',
          'access-control-allow-methods': 'GET, POST',
        })
        .end();
    } else if (tv) {
      send(200, await forTv(path, request));
    } else if (path === '/' && request.method === 'GET') {
      response
        .writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'referrer-policy': 'no-referrer',
          'content-security-policy':
            "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        })
        .end(PAGE);
    } else if (path === '/open' && request.method === 'POST') {
      // Other websites cannot send this header.
      send(
        200,
        openWith(request.headers['x-code'] ?? '', fromHere(request)),
      );
    } else if (path.startsWith('/api/') && request.method === 'POST') {
      // Other websites cannot send this header, nor know the key.
      if (!equal(request.headers['x-key'] ?? '', state.key)) {
        throw new Refusal(401, 'Ouvrez la page avec le lien complet.');
      }
      const name = path.slice('/api/'.length);
      if (!Object.hasOwn(actions, name)) {
        throw new Refusal(404, 'Introuvable.');
      }
      const result = await actions[name](await body(request));
      send(200, result ?? view());
    } else {
      throw new Refusal(404, 'Introuvable.');
    }
  } catch (error) {
    if (!response.headersSent) {
      send(
        error.status >= 400 && error instanceof Refusal ? error.status : 400,
        {
          error: error.message,
        },
      );
    } else {
      response.destroy();
    }
  }
});

/** The new gateway runs under this one, so its window and Ctrl + C still work. */
function restart() {
  server.close(() => {
    const next = spawn(process.execPath, [OWN, ...process.argv.slice(2)], {
      stdio: 'inherit',
      cwd: dirname(OWN),
      env: {...process.env, NO_OPEN: '1'},
    });
    const pass = (signal) => next.kill(signal);
    process.on('SIGINT', () => {});
    process.on('SIGTERM', pass);
    process.on('SIGHUP', pass);
    next.on('exit', (code) => process.exit(code ?? 0));
    next.on('error', () => process.exit(1));
  });
  server.closeAllConnections();
}

const local = `http://127.0.0.1:${PORT}/#${state.key}`;
function openPage() {
  if (process.env.NO_OPEN) {
    return;
  }
  const [command, args] =
    process.platform === 'darwin'
      ? ['open', [local]]
      : process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', local]]
      : ['xdg-open', [local]];
  spawn(command, args, {stdio: 'ignore', detached: true})
    .on('error', () => {})
    .unref();
}

/** Opened twice: shows the gateway that runs, or says what to close. */
async function alreadyOpen() {
  let other;
  try {
    const reply = await fetch(`http://127.0.0.1:${PORT}/tv/hello`, {
      signal: AbortSignal.timeout(3000),
    });
    other = await reply.json();
  } catch {}
  if (other?.service !== 'tivi-passerelle') {
    console.log(
      `Un autre programme utilise le port ${PORT} : fermez-le, puis rouvrez la passerelle.`,
    );
    process.exit(1);
  }
  if (other.release !== VERSION) {
    console.log(
      `Une autre version de la passerelle est restée ouverte. Fermez sa fenêtre de terminal, puis rouvrez celle-ci (${VERSION}).`,
    );
    process.exit(1);
  }
  console.log('La passerelle est déjà ouverte : sa page s’affiche.');
  openPage();
}

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    void alreadyOpen();
    return;
  }
  console.log(`La passerelle n'a pas pu démarrer : ${error.message}`);
  process.exit(1);
});
server.listen(PORT, () => {
  console.log(
    `Passerelle tivi ouverte sur le port ${PORT}.\nAdresse à saisir sur la télé, si besoin : ${lan()}\nPour l'arrêter : Ctrl + C`,
  );
  openPage();
});
