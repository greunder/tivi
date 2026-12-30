/** The settings the gateway shares with the TV: cleaning, merging, masking. */

/** Also inside the TV app, whose page may not have `randomUUID`. */
const newId = () =>
  Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

export const KINDS = ['live', 'movie', 'series'];
const PROVIDERS = ['xtream', 'm3u'];
const LANGUAGES = ['fr', 'en', 'de', 'es', 'it', 'ru', 'uk'];
/** Allowed values; the TV checks them once more when it receives them. */
export const PREFERENCES = {
  layout: ['cinema', 'shelf'],
  theme: [
    'graphite',
    'catppuccin-mocha',
    'tokyo-night',
    'dracula',
    'nord',
    'gruvbox-dark',
    'rose-pine',
    'obsidian',
    'cinema-amber',
    'midnight',
    'crimson',
    'kanagawa',
    'everforest',
  ],
  accent: [
    'theme',
    'blue',
    'cyan',
    'green',
    'yellow',
    'orange',
    'red',
    'pink',
    'purple',
  ],
  epg: [true, false],
  seriesAutoplay: [true, false],
  playerUpNextCard: [true, false],
  seekStep: [5, 10, 15, 30, 60],
  pictureFit: ['contain', 'cover', 'zoom', 'fill'],
  subtitleSize: ['small', 'normal', 'large'],
};

export const emptySettings = () => ({
  sources: [],
  activeId: '',
  tmdb: {enabled: false, apiKey: '', language: 'fr'},
  preferences: {},
});

const text = (value, limit) =>
  typeof value === 'string' ? value.trim().slice(0, limit) : '';

/** Keeps the port in sight: many providers name it, even the usual 80. */
export function serverUrl(value, provider) {
  let typed = text(value, 4096);
  if (!/^[a-z]+:\/\//i.test(typed)) {
    typed = `http://${typed}`;
  }
  let url;
  try {
    url = new URL(typed);
  } catch {
    throw new Error("L'adresse du serveur n'est pas valable.");
  }
  if (!/^https?:$/.test(url.protocol) || url.username || !url.hostname) {
    throw new Error("L'adresse doit commencer par http:// ou https://.");
  }
  if (provider === 'm3u') {
    return url.href;
  }
  const port = url.port || (url.protocol === 'https:' ? '443' : '80');
  const path = url.pathname
    .replace(/\/(player_api|get|xmltv)\.php$/i, '')
    .replace(/\/+$/, '');
  return `${url.protocol}//${url.hostname}:${port}${path}`;
}

function cleanHidden(value) {
  const hidden = {};
  for (const kind of KINDS) {
    if (Array.isArray(value?.[kind])) {
      const ids = value[kind].filter((id) => typeof id === 'string');
      if (ids.length) {
        hidden[kind] = [...new Set(ids)].slice(0, 5000);
      }
    }
  }
  // Single channels, taken out with the remote; the name is for the page.
  if (Array.isArray(value?.channels)) {
    const channels = value.channels
      .filter((channel) => typeof channel?.id === 'string')
      .map(({id, name}) => ({id, name: text(name, 200)}))
      .slice(0, MOST_CHANNELS);
    if (channels.length) {
      hidden.channels = channels;
    }
  }
  return Object.keys(hidden).length ? hidden : undefined;
}

const MOST_CHANNELS = 5000;
/**
 * Takes entries out of a source's lists and puts others back. Only the
 * difference is asked for: the TV may have taken something out meanwhile.
 */
export function changeHidden(source, part, remove = [], restore = []) {
  const back = new Set(restore.map(String));
  const idOf = (entry) => (part === 'channels' ? entry.id : entry);
  const next = new Map();
  for (const entry of [...(source.hidden?.[part] ?? []), ...remove]) {
    if (!back.has(idOf(entry))) {
      next.set(idOf(entry), entry);
    }
  }
  if (part === 'channels' && next.size > MOST_CHANNELS) {
    throw new Error(
      `Pas plus de ${MOST_CHANNELS} chaînes une par une : retirez plutôt des catégories entières.`,
    );
  }
  const {hidden: _, ...rest} = source;
  const hidden = cleanHidden({...source.hidden, [part]: [...next.values()]});
  return hidden ? {...rest, hidden} : rest;
}

/** A source from the page or a TV; throws when it cannot work. */
export function cleanSource(value) {
  const provider = PROVIDERS.includes(value?.provider)
    ? value.provider
    : 'xtream';
  const source = {
    id: text(value?.id, 200) || `web-${newId()}`,
    name: text(value?.name, 100),
    provider,
    url: serverUrl(value?.url, provider),
  };
  if (!source.name) {
    source.name = new URL(source.url).hostname;
  }
  if (provider === 'xtream') {
    source.username = text(value?.username, 512);
    source.password = text(value?.password, 512);
    if (!source.username || !source.password) {
      throw new Error("Il manque le nom d'utilisateur ou le mot de passe.");
    }
  }
  for (const key of ['userAgent', 'referrer', 'origin']) {
    const extra = text(value?.[key], 512);
    if (extra) {
      source[key] = extra;
    }
  }
  const hidden = cleanHidden(value?.hidden);
  if (hidden) {
    source.hidden = hidden;
  }
  return source;
}

export function cleanSettings(value) {
  const settings = emptySettings();
  for (const source of Array.isArray(value?.sources) ? value.sources : []) {
    // As the TV wrote it: rewriting its address here would never end.
    if (PROVIDERS.includes(source?.provider) && text(source.id, 200)) {
      const checked = cleanSource(source);
      settings.sources.push({...checked, url: text(source.url, 4096)});
    }
  }
  settings.activeId = text(value?.activeId, 200);
  settings.tmdb = {
    enabled: value?.tmdb?.enabled === true,
    apiKey: text(value?.tmdb?.apiKey, 4096),
    language: LANGUAGES.includes(value?.tmdb?.language)
      ? value.tmdb.language
      : 'fr',
  };
  for (const [key, allowed] of Object.entries(PREFERENCES)) {
    const wanted = value?.preferences?.[key];
    if (allowed.includes(wanted)) {
      settings.preferences[key] = wanted;
    }
  }
  return settings;
}

/**
 * Both sides changed, or meet for the first time: nothing gets lost, and the
 * gateway decides where they disagree.
 */
const twin = (a, b) =>
  a.id === b.id ||
  (!!a.username &&
    a.username === b.username &&
    new URL(a.url).host === new URL(b.url).host);
export function mergeSettings(gateway, tv, renames = false) {
  // One account entered on both sides keeps the TV's id: favourites and
  // viewing positions there belong to it. A TV that renames them itself takes
  // the gateway's instead, which the other TVs already use.
  const renamed = new Map();
  const sources = gateway.sources.map((source) => {
    const theirs = tv.sources.find((other) => twin(source, other));
    const id = renames ? source.id : theirs?.id ?? source.id;
    renamed.set(source.id, id);
    const hidden = cleanHidden({...theirs?.hidden, ...source.hidden});
    return {...source, id, ...(hidden ? {hidden} : {})};
  });
  sources.push(
    ...tv.sources.filter(
      (source) => !sources.some((other) => twin(source, other)),
    ),
  );
  const chosen = renamed.get(gateway.activeId);
  const active = (id) => sources.some((source) => source.id === id);
  return {
    sources,
    activeId: active(chosen)
      ? chosen
      : active(tv.activeId)
      ? tv.activeId
      : sources[0]?.id ?? '',
    tmdb: gateway.tmdb.apiKey ? gateway.tmdb : tv.tmdb,
    preferences: {...tv.preferences, ...gateway.preferences},
  };
}

/** The playlists of a TV, added to those of the space it enters. */
export const joinSettings = (space, tv) => mergeSettings(space, tv, true);

/** One exchange with a TV. Returns the new state and the answer. */
export function exchange(state, revision, sent, renames = false) {
  let {settings} = state;
  let now = state.revision;
  if (sent) {
    const theirs = cleanSettings(sent);
    settings =
      revision === now && now > 0 ? theirs : mergeSettings(settings, theirs, renames);
    if (JSON.stringify(settings) !== JSON.stringify(state.settings)) {
      now++;
    }
  }
  // Up to date when the TV already holds exactly this.
  const current =
    sent && JSON.stringify(cleanSettings(sent)) === JSON.stringify(settings);
  return {
    state: {...state, settings, revision: now},
    answer:
      current || (!sent && revision === now)
        ? {revision: now}
        : {revision: now, settings},
  };
}

/**
 * A playlist's address, and those of its channels, often hold the login: the
 * page gets this short name of a channel instead.
 */
export function channelName(address) {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < address.length; i++) {
    const code = address.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `c${(b >>> 0).toString(36)}${(a >>> 0).toString(36)}`;
}

function maskedSource({password, ...source}) {
  if (source.provider !== 'm3u') {
    return {...source, hasPassword: !!password};
  }
  const channels = source.hidden?.channels?.map(({id, name}) => ({
    id: channelName(id),
    name,
  }));
  return {
    ...source,
    url: '',
    host: new URL(source.url).host,
    ...(channels ? {hidden: {...source.hidden, channels}} : {}),
  };
}

/** For the page: passwords and keys never leave the gateway again. */
export function masked(settings) {
  return {
    ...settings,
    sources: settings.sources.map(maskedSource),
    tmdb: {
      enabled: settings.tmdb.enabled,
      language: settings.tmdb.language,
      hasKey: !!settings.tmdb.apiKey,
    },
  };
}
