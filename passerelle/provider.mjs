/** Asks providers and TMDB on behalf of the page. */
import http from 'node:http';
import https from 'node:https';
import {createGunzip, createInflate} from 'node:zlib';

const AGENT = 'Mozilla/5.0 (Linux) AppleWebKit/537.36 Chrome/120 Safari/537.36';
const LIMIT = 200 * 1024 * 1024;

/** The text at an address; errors never carry it, as it holds the password. */
export function read(address, headers = {}, hops = 0) {
  return new Promise((resolve, reject) => {
    let url;
    try {
      url = new URL(address);
    } catch {
      reject(new Error('Adresse non valable.'));
      return;
    }
    if (!/^https?:$/.test(url.protocol) || hops > 5) {
      reject(new Error('Adresse non valable.'));
      return;
    }
    const request = (url.protocol === 'https:' ? https : http).get(
      url,
      {
        headers: {
          'user-agent': AGENT,
          'accept-encoding': 'gzip, deflate',
          ...headers,
        },
        insecureHTTPParser: true,
      },
      (reply) => {
        const {statusCode = 0} = reply;
        const {location} = reply.headers;
        if (statusCode >= 300 && statusCode < 400 && location) {
          reply.destroy();
          let next;
          try {
            next = new URL(location, url).href;
          } catch {
            reject(new Error('Adresse non valable.'));
            return;
          }
          read(next, {}, hops + 1).then(resolve, reject);
          return;
        }
        if (statusCode !== 200) {
          reply.destroy();
          const error = new Error(
            `Le serveur a répondu avec l'erreur ${statusCode}.`,
          );
          error.status = statusCode;
          reject(error);
          return;
        }
        const encoding = reply.headers['content-encoding'];
        const body =
          encoding === 'gzip'
            ? reply.pipe(createGunzip())
            : encoding === 'deflate'
            ? reply.pipe(createInflate())
            : reply;
        const parts = [];
        let size = 0;
        const failed = () => reject(new Error("La réponse s'est interrompue."));
        reply.on('error', failed);
        body.on('error', failed);
        body.on('data', (part) => {
          size += part.length;
          if (size > LIMIT) {
            reply.destroy();
            reject(new Error('La réponse est trop grande.'));
          } else {
            parts.push(part);
          }
        });
        body.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
      },
    );
    request.setTimeout(30000, () => request.destroy(new Error('late')));
    request.on('error', (error) =>
      reject(
        new Error(
          error.message === 'late'
            ? "Le serveur n'a pas répondu à temps."
            : 'Le serveur est injoignable.',
        ),
      ),
    );
  });
}

async function xtream(source, action, extra = {}) {
  const url = new URL(`${source.url.replace(/\/+$/, '')}/player_api.php`);
  for (const [name, value] of Object.entries({
    username: source.username,
    password: source.password,
    ...(action ? {action} : {}),
    ...extra,
  })) {
    url.searchParams.set(name, value);
  }
  try {
    return JSON.parse(await read(url.href));
  } catch (error) {
    if ([401, 403, 511, 512].includes(error.status)) {
      throw new Error('Le fournisseur refuse ces identifiants.');
    }
    throw error instanceof SyntaxError
      ? new Error('Ce serveur ne répond pas comme un compte Xtream.')
      : error;
  }
}

const VOD = /\.(mp4|mkv|avi|mov|m4v|wmv|flv|webm)(\?|$)/i;
/** Entries of a playlist: name, group and kind, as the TV app sorts them. */
export function parsePlaylist(text) {
  const entries = [];
  let name = '';
  let group = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^#EXTINF/i.test(line)) {
      group = /group-title="([^"]*)"/i.exec(line)?.[1] ?? '';
      name = line
        .replace(/"[^"]*"/g, '')
        .split(',')
        .slice(1)
        .join(',')
        .trim();
    } else if (/^#EXTGRP:/i.test(line)) {
      group ||= line.slice(8).trim();
    } else if (line && !line.startsWith('#')) {
      const vod =
        !/^[a-z]+:\/\/[^/]+\/live\//i.test(line) &&
        (VOD.test(line) || /\/(movies?|vod|series)\//i.test(line));
      entries.push({name, group, url: line, kind: vod ? 'movie' : 'live'});
      name = group = '';
    }
  }
  return entries;
}
const playlists = new Map();
async function playlist(source) {
  const kept = playlists.get(source.url);
  if (kept && Date.now() - kept.at < 600000) {
    return kept.entries;
  }
  const entries = parsePlaylist(await read(source.url));
  if (!entries.length) {
    throw new Error('Cette adresse ne contient pas de playlist.');
  }
  playlists.clear();
  playlists.set(source.url, {at: Date.now(), entries});
  return entries;
}

const TYPES = {live: 'live', movie: 'vod', series: 'series'};
const names = new Intl.Collator('fr', {numeric: true});

export async function categories(source, kind) {
  if (source.provider === 'm3u') {
    const counts = new Map();
    for (const entry of await playlist(source)) {
      if (entry.kind === kind && entry.group) {
        counts.set(entry.group, (counts.get(entry.group) ?? 0) + 1);
      }
    }
    return [...counts].map(([id, count]) => ({id, name: id, count}));
  }
  const rows = await xtream(source, `get_${TYPES[kind]}_categories`);
  if (!Array.isArray(rows)) {
    throw new Error("Le fournisseur n'a pas envoyé ses catégories.");
  }
  return rows.map((row) => ({
    id: String(row.category_id),
    name: String(row.category_name ?? ''),
  }));
}

const MARKS = String.raw`(?:[\p{So}•·=*#~_–—-]\s*){2,}`;
const FRAMED = new RegExp(String.raw`^\s*${MARKS}.*?${MARKS}$`, 'u');
/** A title among the channels, which the TV leaves out too. */
export const isHeading = (name) =>
  FRAMED.test(name) || /^\s*\|[^|]*\|\s*$/.test(name);

/** Every channel, under the id by which the TV knows it. */
export async function channels(source) {
  if (source.provider === 'm3u') {
    return (await playlist(source))
      .filter(({kind, name}) => kind === 'live' && !isHeading(name))
      .map(({url, name, group}) => ({id: url, name, category: group}));
  }
  const rows = await xtream(source, 'get_live_streams');
  if (!Array.isArray(rows)) {
    throw new Error("Le fournisseur n'a pas envoyé ses chaînes.");
  }
  return rows
    .map((row) => ({
      id: String(row.stream_id ?? row.id ?? ''),
      name: String(row.name ?? ''),
      category: String(row.category_id ?? ''),
    }))
    .filter(({name}) => !isHeading(name));
}

export async function titles(source, kind, category) {
  const rows =
    source.provider === 'm3u'
      ? (await playlist(source)).filter(
          (entry) => entry.kind === kind && entry.group === category,
        )
      : await xtream(
          source,
          kind === 'series' ? 'get_series' : `get_${TYPES[kind]}_streams`,
          {category_id: category},
        );
  if (!Array.isArray(rows)) {
    throw new Error("Le fournisseur n'a pas envoyé cette liste.");
  }
  const all = rows
    // Some servers ignore the category and send everything.
    .filter(
      (row) =>
        source.provider === 'm3u' ||
        row.category_id === undefined ||
        String(row.category_id) === category,
    )
    .map((row) => String(row.name ?? row.title ?? ''))
    .filter(Boolean);
  return {
    total: all.length,
    titles: (kind === 'live' ? all : all.sort(names.compare)).slice(0, 200),
  };
}

export async function check(source) {
  if (source.provider === 'm3u') {
    return {text: `Playlist lue : ${(await playlist(source)).length} titres.`};
  }
  const {user_info: user} = Object(await xtream(source, ''));
  if (!user || String(user.auth) === '0') {
    throw new Error('Le fournisseur refuse ces identifiants.');
  }
  const until = Number(user.exp_date)
    ? ` jusqu'au ${new Date(user.exp_date * 1000).toLocaleDateString('fr-FR')}`
    : '';
  const lines = Number(user.max_connections);
  if (user.status && user.status !== 'Active') {
    throw new Error(`Compte reconnu, mais son état est « ${user.status} ».`);
  }
  return {
    text: `Compte actif${until}${
      lines ? `, ${lines} écran${lines > 1 ? 's' : ''} à la fois` : ''
    }.`,
  };
}

/** A short API key goes in the address, a long read token in a header. */
export async function checkTmdb(key) {
  const url = new URL('https://api.themoviedb.org/3/configuration');
  const long = key.startsWith('eyJ');
  if (!long) {
    url.searchParams.set('api_key', key);
  }
  try {
    await read(url.href, long ? {authorization: `Bearer ${key}`} : {});
  } catch (error) {
    throw error.status === 401 ? new Error('TMDB refuse cette clé.') : error;
  }
}
