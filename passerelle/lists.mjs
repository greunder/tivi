import {accountRefusal, accountText, readAccount} from './account.mjs';

/**
 * What a provider or TMDB offers, for the page of the gateway. Shared by the
 * gateway of a computer and the one inside the TV app: each gives its own way
 * to read an address. `read` throws an error with the reply's `status`.
 */
/** What went wrong with a playlist, and what to do about it. */
export async function told(error, source, info, connected) {
  const {why, status} = error;
  const about = (text) => `« ${source.name} » : ${text}`;
  if (why) {
    if (['ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'ENETDOWN', 'EHOSTUNREACH'].includes(why) && !(await connected())) {
      return about('la passerelle n’a plus accès à internet. Vérifiez la connexion de la maison, puis réessayez.');
    }
    if (why === 'ENOTFOUND') {
      return about('son serveur est introuvable. Son adresse a peut-être changé : demandez-la à votre fournisseur, puis corrigez-la avec « Modifier » dans « Playlists ».');
    }
    if (['late', 'ETIMEDOUT'].includes(why)) {
      return about('son serveur n’a pas répondu à temps. Il est peut-être surchargé : réessayez dans quelques minutes.');
    }
    if (why === 'unknown') {
      return about('son serveur est introuvable ou ne répond pas. Réessayez plus tard ; si cela dure, demandez à votre fournisseur si l’adresse a changé.');
    }
    return about('son serveur ne répond pas. Il est peut-être en panne : réessayez plus tard, ou demandez à votre fournisseur.');
  }
  // Known before this refusal: nothing more is asked.
  const until = info?.until;
  if ([401, 403, 511, 512].includes(status) && (info?.state === 'expired' || (until && until < Date.now()))) {
    return about(`l’abonnement a expiré${until ? ` le ${new Date(until).toLocaleDateString('fr-FR', {day: 'numeric', month: 'long', year: 'numeric'})}` : ''}. Renouvelez-le auprès de votre fournisseur.`);
  }
  return about(error.message.replace(/^[LC](?=[eae])/, (first) => first.toLowerCase()));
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
const TYPES = {live: 'live', movie: 'vod', series: 'series'};
const names = new Intl.Collator('fr', {numeric: true});

const MARKS = String.raw`(?:[\p{So}•·=*#~_–—-]\s*){2,}`;
const FRAMED = new RegExp(String.raw`^\s*${MARKS}.*?${MARKS}$`, 'u');
/** A title among the channels, which the TV leaves out too. */
export const isHeading = (name) =>
  FRAMED.test(name) || /^\s*\|[^|]*\|\s*$/.test(name);

/** @param {(address: string, headers?: Record<string, string>) => Promise<string>} read */
export function createLists(read) {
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
      const refused = (message) =>
        Object.assign(new Error(message), {status: error.status});
      // A blocked address looks the same as a refused login: neither is blamed.
      if (error.status === 403) {
        throw refused(
          'Le serveur refuse la connexion (403). L’adresse internet de la maison est peut-être bloquée : attendez un moment, sans insister, ou demandez à votre fournisseur.',
        );
      }
      if (error.status === 429) {
        throw refused(
          'Le serveur a reçu trop de demandes (429). Attendez quelques minutes avant de réessayer.',
        );
      }
      if ([401, 511, 512].includes(error.status)) {
        throw refused('Le fournisseur refuse ces identifiants.');
      }
      throw error instanceof SyntaxError
        ? new Error('Ce serveur ne répond pas comme un compte Xtream.')
        : error;
    }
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

  async function categories(source, kind) {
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

  /** Every channel, under the id by which the TV knows it. */
  async function channels(source) {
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

  async function titles(source, kind, category) {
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

  async function check(source) {
    if (source.provider === 'm3u') {
      return {
        text: `Playlist lue : ${(await playlist(source)).length} titres.`,
      };
    }
    const info = await account(source);
    if (!info.at) {
      throw new Error('Le fournisseur refuse ces identifiants.');
    }
    const {line, warning} = accountText(info);
    if (warning && ['expired', 'disabled'].includes(info.state)) {
      throw Object.assign(new Error(warning), {info});
    }
    return {text: [line, warning].filter(Boolean).join(' · '), info};
  }
  /** One request: the subscription as its provider sees it now. */
  async function account(source) {
    const {user_info: user} = Object(await xtream(source, ''));
    return readAccount(source, user) ?? accountRefusal(source, 401);
  }
  /** The same, where a refusal is an answer like another. */
  const readSubscription = (source) =>
    account(source).catch((error) => accountRefusal(source, error.status));

  /** A short API key goes in the address, a long read token in a header. */
  async function checkTmdb(key) {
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

  return {
    categories,
    channels,
    titles,
    check,
    readSubscription,
    checkTmdb,
    /** Frees a playlist kept for the next question: a TV has little memory. */
    forget: () => playlists.clear(),
  };
}
