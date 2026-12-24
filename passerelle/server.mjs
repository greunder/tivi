// Passerelle web de tivi : node passerelle/server.mjs
import {spawn} from 'node:child_process';
import {createHash, randomBytes, randomInt, timingSafeEqual} from 'node:crypto';
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import {homedir, networkInterfaces} from 'node:os';
import {dirname, join} from 'node:path';
import {categories, channels, check, checkTmdb, titles} from './provider.mjs';
import {
  changeHidden,
  cleanSettings,
  cleanSource,
  emptySettings,
  exchange,
  KINDS,
  masked,
} from './settings.mjs';

const PORT = Number(process.env.PORT) || 4780;
const FILE =
  process.env.TIVI_DATA || join(homedir(), '.tivi', 'passerelle.json');
const PAGE = readFileSync(new URL('page.html', import.meta.url));
const PAIRING_MS = 5 * 60 * 1000;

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
  return {...state, settings: cleanSettings(state.settings)};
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

const lan = () =>
  Object.values(networkInterfaces())
    .flat()
    .find((entry) => entry.family === 'IPv4' && !entry.internal)?.address ??
  '127.0.0.1';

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
    return {service: 'tivi-passerelle', version: 1};
  }
  if (request.method !== 'POST') {
    throw new Refusal(404, 'Introuvable.');
  }
  const sent = await body(request);
  if (path === '/tv/pair') {
    if (waiting().size >= 5) {
      throw new Refusal(429, 'Trop de demandes.');
    }
    const id = secret();
    const asked = {
      secret: secret(),
      code: String(randomInt(1000, 10000)),
      name: String(sent.name ?? 'Fire TV').slice(0, 60),
      status: 'waiting',
      at: Date.now(),
    };
    requests.set(id, asked);
    return {id, secret: asked.secret, code: asked.code};
  }
  if (path.startsWith('/tv/pair/')) {
    const id = path.slice('/tv/pair/'.length);
    const asked = waiting().get(id);
    if (!asked || !equal(asked.secret, sent.secret)) {
      return {status: 'refused'};
    }
    if (asked.status !== 'waiting') {
      requests.delete(id);
    }
    return {status: asked.status, token: asked.token};
  }
  if (path === '/tv/sync') {
    const token = /^Bearer (.+)$/.exec(
      request.headers.authorization ?? '',
    )?.[1];
    const tv = state.tvs.find(({tokenHash}) => tokenHash === hash(token));
    if (!token || !tv) {
      throw new Refusal(401, 'Télé inconnue.');
    }
    seen.set(tv.id, Date.now());
    const {state: next, answer} = exchange(
      state,
      Number(sent.revision) || 0,
      sent.settings,
    );
    if (next.revision !== state.revision) {
      save(next);
    }
    return answer;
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
      asked.token = secret();
      save({
        ...state,
        tvs: [
          ...state.tvs,
          {
            id: secret(),
            name: asked.name,
            tokenHash: hash(asked.token),
            paired: Date.now(),
          },
        ],
      });
    }
    asked.status = accept ? 'accepted' : 'refused';
  },
  async 'tv/delete'({id}) {
    save({...state, tvs: state.tvs.filter((tv) => tv.id !== id)});
  },
  async state() {},
};
const view = () => ({
  settings: masked(state.settings),
  revision: state.revision,
  tvs: state.tvs.map(({id, name}) => ({id, name, seen: seen.get(id) ?? 0})),
  requests: [...waiting()]
    .filter(([, {status}]) => status === 'waiting')
    .map(([id, {name, code}]) => ({id, name, code})),
  address: `http://${lan()}:${PORT}/#${state.key}`,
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
        // The TV's page has no address of its own; its token protects it.
        ...(tv ? {'access-control-allow-origin': '*'} : {}),
      })
      .end(JSON.stringify(value));
  try {
    if (tv && request.method === 'OPTIONS') {
      response
        .writeHead(204, {
          'access-control-allow-origin': '*',
          'access-control-allow-headers':
            'content-type, authorization, x-vega-stream',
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

server.on('error', (error) => {
  console.log(
    error.code === 'EADDRINUSE'
      ? 'La passerelle est déjà ouverte.'
      : `La passerelle n'a pas pu démarrer : ${error.message}`,
  );
  process.exit(1);
});
server.listen(PORT, () => {
  const local = `http://127.0.0.1:${PORT}/#${state.key}`;
  console.log(
    `Passerelle tivi ouverte sur le port ${PORT}.\nAdresse à saisir sur la télé, si besoin : ${lan()}\nPour l'arrêter : Ctrl + C`,
  );
  if (!process.env.NO_OPEN) {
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
});
