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
import {isIP} from 'node:net';
import {homedir, hostname, networkInterfaces} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {keepsakes} from './keepsake.mjs';
import {accountText, cleanAccounts, exchangeAccounts} from './account.mjs';
import {createActions, Refusal} from './actions.mjs';
import * as provider from './provider.mjs';
import {agree, commitment, pairingKeys, seal, unseal} from './secret.mjs';
import {
  cleanSettings,
  emptySettings,
  exchange,
  joinSettings,
  masked,
} from './settings.mjs';
import {BUILD, createUpdater, fingerprint, VERSION} from './update.mjs';

const PORT = Number(process.env.PORT) || 4780;
const FILE = resolve(
  process.env.TIVI_DATA || join(homedir(), '.tivi', 'passerelle.json'),
);
/** Full path: the folder it was opened from may be replaced meanwhile. */
const OWN = fileURLToPath(import.meta.url);
const PAGE = readFileSync(new URL('page.html', import.meta.url), 'utf8')
  .replace(/\{\{(VERSION|BUILD)\}\}/g, (_, name) =>
    name === 'BUILD' ? BUILD : VERSION,
  )
  // What only the page inside the TV app fills in.
  .replace(/\{\{STICK\}\}|<!--SECRET-->\n/g, '');
/** A pairing code lasts this long, for a few tries. */
const PAIRING_MS = 5 * 60 * 1000;
const PAIRING_TRIES = 5;
/** A code shown on a paired TV opens the page this long. */
const OPENING_MS = 10 * 60 * 1000;
const OPENING_TRIES = 5;
/**
 * TVs that may ask at once and in five minutes. Without the second limit, a
 * device could ask until it gets the very code the real TV shows.
 */
const ASKING = 5;
const ASKING_EACH = 3;
const ASKED_EACH = 12;
const ASKED = 40;
/** Wrong codes from other devices before they all have to wait. */
const GUESSES = 10;
/** TVs with playlists of their own; any device at home can pretend to be one. */
const APART = 20;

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
    return {
      key: secret(),
      revision: 0,
      settings: emptySettings(),
      tvs: [],
      phones: [],
      apart: {},
    };
  }
  // A damaged file stops the start: it is never replaced by an empty one.
  const state = JSON.parse(saved);
  const clean = (space) => ({
    ...space,
    settings: cleanSettings(space.settings),
    accounts: cleanAccounts(space.accounts, space.settings?.sources ?? []),
    // Before 1.1.0 a TV had no key of its own: it has to be paired again.
    tvs: (space.tvs ?? []).filter(({key}) => key),
    phones: (space.phones ?? []).filter(({proof}) => proof),
  });
  return {
    ...clean(state),
    apart: Object.fromEntries(
      Object.entries(state.apart ?? {}).map(([id, space]) => [id, clean(space)]),
    ),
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

/**
 * A space: playlists, settings, and the TVs and phones that share them. The
 * first one, '', is the gateway's own and holds what was saved before. A TV
 * whose code is typed on an unknown phone gets a new one, apart: any device
 * at home can play both the TV and the phone, and must not reach the others.
 * An older gateway does not know `apart`, and gives those devices nothing.
 */
const MAIN = '';
const spaceOf = (id) => (id === MAIN ? state : state.apart[id]);
const put = (id, part) =>
  save(
    id === MAIN
      ? {...state, ...part}
      : {...state, apart: {...state.apart, [id]: {...state.apart[id], ...part}}},
  );
const spaces = () => [MAIN, ...Object.keys(state.apart)];
function drop(id) {
  const {[id]: _, ...apart} = state.apart;
  save({...state, apart});
}
/** Nobody can reach it any more. */
function tidy(id) {
  if (id !== MAIN && !spaceOf(id).tvs.length && !spaceOf(id).phones.length) {
    drop(id);
  }
}
function newSpace() {
  const ids = Object.keys(state.apart);
  if (ids.length >= APART) {
    // Those never used go first; one in use is never taken away.
    const unused = ids.find((id) => !state.apart[id].used);
    if (!unused) {
      throw new Refusal(
        429,
        'Trop de télés associées. Retirez-en une avant d’en ajouter.',
      );
    }
    drop(unused);
  }
  const id = secret();
  save({
    ...state,
    apart: {
      ...state.apart,
      [id]: {
        // Far from every other count: a TV that changes space never seems
        // up to date there, which would erase what the space holds.
        revision: randomInt(2 ** 32, 2 ** 47),
        settings: emptySettings(),
        accounts: {},
        tvs: [],
        phones: [],
      },
    },
  });
  return id;
}
const tvIn = (id) => {
  const space = spaces().find((one) =>
    spaceOf(one).tvs.some((tv) => tv.id === id),
  );
  return space === undefined
    ? undefined
    : {space, tv: spaceOf(space).tvs.find((tv) => tv.id === id)};
};

const kept = keepsakes(join(dirname(FILE), 'sauvegardes'));

/** TVs whose code is on the screen; kept in memory only. */
const requests = new Map();
/** What was tried lately, to stop whoever tries too much. */
const lately = (ms) => {
  let times = [];
  const recent = () => (times = times.filter(({at}) => Date.now() - at < ms));
  return {
    add: (from) => recent().push({at: Date.now(), from}),
    count: (from) =>
      recent().filter((one) => from === undefined || one.from === from).length,
  };
};
const askedLately = lately(PAIRING_MS);
const wrongLately = lately(OPENING_MS);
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

/** Codes that open the page now, one per TV or page; kept in memory only. */
const openings = new Map();
/** Only a paired TV or an open page gets one, for its own space. */
function openingCode(space, from) {
  const code = String(randomInt(1e6)).padStart(6, '0');
  openings.set(from, {
    code,
    space,
    from,
    until: Date.now() + OPENING_MS,
    tries: OPENING_TRIES,
  });
  return {code, lasts: OPENING_MS};
}
function opened() {
  openings.forEach(({until, tries, space}, from) => {
    if (Date.now() > until || tries <= 0 || !spaceOf(space)) {
      openings.delete(from);
    }
  });
  return [...openings.values()];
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
  return (
    own.includes(addressOf(request)) &&
    ['localhost', ...own].includes(hostOf(request))
  );
}
const addressOf = (request) =>
  String(request.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
const hostOf = (request) =>
  String(request.headers.host ?? '')
    .replace(/:\d+$/, '')
    .replace(/^\[|\]$/g, '')
    .toLowerCase();
/**
 * A website may give its own name this computer's address, and its page would
 * then pass for the gateway's. Only an address or this computer's name will do.
 */
function rightPlace(request) {
  const host = hostOf(request);
  const name = hostname().toLowerCase().replace(/\.local$/, '');
  const {origin} = request.headers;
  return (
    (isIP(host) > 0 || ['localhost', name, `${name}.local`].includes(host)) &&
    (origin === undefined || origin === `http://${request.headers.host}`)
  );
}
/** Only these words: what a browser says of itself is not shown as it is. */
const deviceName = (agent = '') =>
  /iPhone/.test(agent)
    ? 'iPhone'
    : /iPad/.test(agent)
    ? 'iPad'
    : /Android/.test(agent)
    ? 'Téléphone Android'
    : 'Autre appareil';
/** Its own key: taking one device out leaves the others in. */
function newPhone(name) {
  const key = secret();
  return {
    key,
    phone: {id: secret(), name, proof: hash(key), paired: Date.now()},
  };
}
/** Who shows this key: the space it opens, and the phone unless it is here. */
function holderOf(key) {
  if (key && equal(key, state.key)) {
    return {space: MAIN};
  }
  const proof = hash(key);
  for (const space of spaces()) {
    const phone = spaceOf(space).phones.find((one) => equal(one.proof, proof));
    if (phone) {
      return {space, phone};
    }
  }
  return undefined;
}
/** One line of plain text: it is read next to a code to compare. */
const plainName = (name) =>
  String(name ?? '')
    .replace(/[^\p{L}\p{N} .,'’()&+_-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40) || 'Télé';
/** A name no other TV has: they all call themselves "Fire TV". */
function freeName(space, wanted, own) {
  const taken = new Set(
    spaceOf(space).tvs.filter(({id}) => id !== own).map(({name}) => name),
  );
  let name = wanted;
  for (let n = 2; taken.has(name); n++) {
    name = `${wanted} ${n}`;
  }
  return name;
}
/** Takes a TV into a space, where it shares the playlists. */
function admit(id, asked, space) {
  const {tvs} = spaceOf(space);
  put(space, {
    tvs: [
      ...tvs,
      {
        id,
        name: freeName(space, asked.name),
        key: asked.key,
        paired: Date.now(),
      },
    ],
  });
  asked.status = 'accepted';
}
function letPhone(space, request) {
  const {key, phone} = newPhone(deviceName(request.headers['user-agent']));
  put(space, {phones: [...spaceOf(space).phones, phone]});
  return key;
}
/** A TV with playlists of its own gets those of another space as well. */
function merge(from, to, tvId) {
  const old = spaceOf(from);
  const tv = old.tvs.find(({id}) => id === tvId);
  const {settings, accounts, tvs, revision} = spaceOf(to);
  const both = joinSettings(settings, old.settings);
  put(to, {
    settings: both,
    revision: revision + 1,
    accounts: cleanAccounts({...old.accounts, ...accounts}, both.sources),
    tvs: [...tvs, {...tv, name: freeName(to, tv.name)}],
  });
  put(from, {tvs: old.tvs.filter(({id}) => id !== tvId)});
  kept.move(tvId, to);
  // Its phones managed this TV only: they open its page again with its code.
  if (!spaceOf(from).tvs.length) {
    drop(from);
  }
}
/**
 * A code read on a TV. It opens the page at once, but never the playlists
 * saved for others: an unknown phone gets a space apart with that TV. A phone
 * already let in, or this computer, takes the TV into its own space.
 */
function openWith(typed, request) {
  const here = fromHere(request);
  const code = String(typed).replace(/\s/g, '');
  const held = holderOf(request.headers['x-key'] ?? '');
  const holder = held ?? (here ? {space: MAIN} : undefined);
  const trusted = here || held?.space === MAIN;
  // A key of a space apart proves nothing: anyone can have made it.
  if (!trusted && wrongLately.count() >= GUESSES) {
    throw new Refusal(429, 'Trop de codes faux. Attendez dix minutes.');
  }
  const asking = [...waiting()].filter(
    ([, asked]) => asked.status === 'waiting' && equal(code, asked.code),
  );
  const open = opened().filter((one) => equal(code, one.code));
  // Two TVs with one code: neither can be told from the other.
  if (asking.length + open.length !== 1) {
    if (!trusted) {
      wrongLately.add();
    }
    openings.forEach((one) => one.tries--);
    if (here) {
      waiting().forEach((asked, id) => {
        asked.tries = (asked.tries ?? PAIRING_TRIES) - 1;
        if (asked.tries <= 0) {
          requests.delete(id);
        }
      });
    }
    throw new Refusal(
      403,
      'Ce code n’est pas valable, ou il a déjà servi. Vérifiez celui qui est affiché sur la télé.',
    );
  }
  const same = () => (held ? request.headers['x-key'] : state.key);
  if (asking.length) {
    const [id, asked] = asking[0];
    const space = holder ? holder.space : newSpace();
    admit(id, asked, space);
    return {key: holder ? same() : letPhone(space, request)};
  }
  const [{space, from}] = open;
  if (holder && holder.space !== space && space !== MAIN && tvIn(from)) {
    // The person decides: this TV will show the playlists of this phone.
    if (request.headers['x-share'] !== 'yes') {
      return {share: tvIn(from).tv.name};
    }
    openings.delete(from);
    merge(space, holder.space, from);
    return {key: same()};
  }
  // Read over someone's shoulder, it opens nothing more.
  openings.delete(from);
  return {
    key: holder?.space === space ? same() : letPhone(space, request),
  };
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
    const from = addressOf(request);
    const open = [...waiting().values()].filter(({status}) =>
      ['opening', 'waiting'].includes(status),
    );
    if (
      open.length >= ASKING ||
      open.filter((asked) => asked.from === from).length >= ASKING_EACH ||
      askedLately.count(from) >= ASKED_EACH ||
      askedLately.count() >= ASKED
    ) {
      throw new Refusal(429, 'Trop de demandes.');
    }
    askedLately.add(from);
    const id = secret();
    const {own, publicKey} = pairingKeys();
    requests.set(id, {
      own,
      commitment: sent.commitment,
      name: plainName(sent.name),
      from,
      status: 'opening',
      at: Date.now(),
    });
    // `scan`: a phone may read the code too; older gateways do not say it.
    return {id, key: publicKey.toString('base64'), scan: true};
  }
  if (path.startsWith('/tv/pair/')) {
    const id = path.slice('/tv/pair/'.length);
    const asked = waiting().get(id);
    if (!asked) {
      // Older TVs only know "refused"; the others ask again.
      return {status: 'refused', gone: true};
    }
    // The TV left the screen that shows the code.
    if (sent.cancel === true && ['opening', 'waiting'].includes(asked.status)) {
      requests.delete(id);
      return {status: 'refused', gone: true};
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
    const found = tvIn(sent.tv);
    if (!found) {
      throw new Refusal(401, 'Télé inconnue.');
    }
    const {space, tv} = found;
    const mine = spaceOf(space);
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
      mine,
      Number(message.revision) || 0,
      message.settings,
      message.renames === true,
    );
    const read = message.accounts
      ? exchangeAccounts(mine.accounts, message.accounts, next.settings.sources)
      : undefined;
    if (
      next.revision !== mine.revision ||
      (space !== MAIN && !mine.used) ||
      (read && JSON.stringify(read.accounts) !== JSON.stringify(mine.accounts))
    ) {
      put(space, {
        settings: next.settings,
        revision: next.revision,
        ...(read ? {accounts: read.accounts} : {}),
        ...(space !== MAIN ? {used: true} : {}),
      });
    }
    // Read first: what this TV sends must not hide what it had before.
    const offers = message.offers ? kept.offers(space) : undefined;
    const restored = message.restore ? kept.get(message.restore, space) : undefined;
    if (message.kept) {
      kept.keep(tv, message.kept, space);
    }
    return {
      session,
      ...seal(tv.key, `gateway ${about}`, {
        ...answer,
        keeps: true,
        ...(read ? {accounts: read.newer} : {}),
        ...(offers ? {offers} : {}),
        ...(restored ? {kept: restored} : {}),
        ...(message.open ? {page: openingCode(space, tv.id)} : {}),
      }),
    };
  }
  throw new Refusal(404, 'Introuvable.');
}

const change = (at, settings) =>
  put(at.space, {
    revision: spaceOf(at.space).revision + 1,
    settings,
    accounts: cleanAccounts(spaceOf(at.space).accounts, settings.sources),
  });
/** A reading made here goes to the TVs with their next message. */
const learn = (at, source, info) => {
  const mine = spaceOf(at.space);
  if (mine) {
    const {accounts} = exchangeAccounts(
      mine.accounts,
      {[source.id]: info},
      mine.settings.sources,
    );
    put(at.space, {accounts});
  }
};
/** What every page may ask about its own playlists. */
const shared = (at) =>
  createActions(
    () => spaceOf(at.space).settings,
    (settings) => change(at, settings),
    provider,
    {
      learn: (source, info) => learn(at, source, info),
      /** What fails says which playlist, and what to do. */
      async ask(source, work) {
        try {
          return await provider.limited.run(at.space !== MAIN, work);
        } catch (error) {
          const {accounts} = spaceOf(at.space) ?? {};
          throw new Error(
            await provider.told(error, source, accounts?.[source.id]),
          );
        }
      },
    },
  );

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
  /** "Autoriser", on this computer or on a phone that shares its playlists. */
  async pair({id, accept}, at) {
    const asked = waiting().get(id);
    if (!asked || asked.status !== 'waiting') {
      throw new Refusal(404, 'Cette demande a expiré.');
    }
    if (accept === true) {
      admit(id, asked, at.space);
    } else {
      asked.status = 'refused';
    }
  },
  /** A code for one more phone, asked from a page already open. */
  async 'phone/invite'(sent, at) {
    return {
      ...openingCode(at.space, `page ${at.space}`),
      address: `http://${lan()}:${PORT}`,
    };
  },
  async 'phone/delete'({id}, at) {
    const {phones} = spaceOf(at.space);
    put(at.space, {phones: phones.filter((phone) => phone.id !== id)});
    tidy(at.space);
  },
  async 'tv/delete'({id}, at) {
    // This computer may also take away a TV with playlists of its own.
    const space = at.phone ? at.space : tvIn(id)?.space ?? at.space;
    const {tvs} = spaceOf(space);
    put(space, {tvs: tvs.filter((tv) => tv.id !== id)});
    tidy(space);
  },
  async 'tv/rename'({id, name}, at) {
    const wanted = String(name ?? '').trim().slice(0, 60);
    if (!wanted) {
      throw new Refusal(400, 'Donnez un nom à cette télé.');
    }
    const given = freeName(at.space, wanted, id);
    put(at.space, {
      tvs: spaceOf(at.space).tvs.map((tv) =>
        tv.id === id ? {...tv, name: given} : tv,
      ),
    });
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
  async state(sent, at) {
    if (at.space === MAIN) {
      void updater.check();
    }
  },
};
/** Not for the phone of a TV apart: they reach this computer, or other TVs. */
const RESERVED = ['pair', 'update', 'update/check'];
const tvView = ({id, name, paired}) => ({
  id,
  name,
  paired: paired ?? 0,
  seen: seen.get(id) ?? 0,
  address: places.get(id) ?? '',
});
function view({space, phone}) {
  const mine = spaceOf(space);
  if (!mine) {
    throw new Refusal(401, 'Entrez de nouveau le code de la télé.');
  }
  const own = space === MAIN;
  return {
    settings: masked(mine.settings),
    accounts: Object.fromEntries(
      mine.settings.sources
        .filter(({provider}) => provider === 'xtream')
        .map(({id}) => [id, accountText(mine.accounts?.[id])]),
    ),
    revision: mine.revision,
    tvs: mine.tvs.map(tvView),
    requests: own
      ? [...waiting()]
          .filter(([, {status}]) => status === 'waiting')
          .map(([id, {name, code}]) => ({id, name, code}))
      : [],
    phones: mine.phones.map(({id, name, paired}) => ({
      id,
      name,
      paired,
      mine: id === phone?.id,
    })),
    // Only this computer sees that there are others.
    ...(own && !phone
      ? {others: Object.values(state.apart).flatMap(({tvs}) => tvs.map(tvView))}
      : {}),
    address: `http://${lan()}:${PORT}`,
    build: BUILD,
    ...(own ? {update: updater.view()} : {}),
  };
}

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
    if (!tv && !rightPlace(request)) {
      throw new Refusal(403, 'Ouvrez la page avec l’adresse affichée sur la télé.');
    }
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
      send(200, openWith(request.headers['x-code'] ?? '', request));
    } else if (path.startsWith('/api/') && request.method === 'POST') {
      // Other websites cannot send this header, nor know the key.
      const at = holderOf(request.headers['x-key'] ?? '');
      if (!at) {
        throw new Refusal(401, 'Ouvrez la page avec le lien complet.');
      }
      const name = path.slice('/api/'.length);
      const known = {...shared(at), ...actions};
      if (
        !Object.hasOwn(known, name) ||
        (at.space !== MAIN && RESERVED.includes(name))
      ) {
        throw new Refusal(404, 'Introuvable.');
      }
      const result = await known[name](await body(request), at);
      send(200, result ?? view(at));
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
