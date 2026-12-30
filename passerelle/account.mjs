/**
 * What a provider says of a subscription: read once, shared with the TVs, and
 * shown with the words the TV uses (libs/tv/util/src/account.ts).
 */
const DAY = 24 * 60 * 60 * 1000;
const STATES = ['active', 'trial', 'expired', 'disabled'];

export function accountWho({url, username}) {
  let host = url;
  try {
    host = new URL(url).host;
  } catch {}
  return `${host}|${String(username ?? '').trim()}`;
}
const count = (value) => {
  const number = Number(value);
  return value === null ||
    value === undefined ||
    value === '' ||
    !Number.isFinite(number) ||
    number < 0
    ? undefined
    : Math.floor(number);
};
export function readAccount(source, user, now = Date.now()) {
  if (!user || typeof user !== 'object') {
    return undefined;
  }
  const stated = String(user.status ?? '')
    .trim()
    .toLowerCase();
  if (!stated && String(user.auth) === '0') {
    return undefined;
  }
  const until = count(user.exp_date);
  return {
    who: accountWho(source),
    at: now,
    state:
      stated === 'expired'
        ? 'expired'
        : stated && !['active', 'trial'].includes(stated)
        ? 'disabled'
        : stated === 'trial' || String(user.is_trial) === '1'
        ? 'trial'
        : 'active',
    ...(until ? {until: until * 1000} : {}),
    used: count(user.active_cons),
    allowed: count(user.max_connections) || undefined,
  };
}
export const accountRefusal = (source, status, now = Date.now()) => ({
  who: accountWho(source),
  at: 0,
  refused: {at: now, status: Number(status) || 0},
});

/** The newest reading and the newest refusal, wherever each was made. */
export function mergeAccount(a, b) {
  if (!a || !b) {
    return a ?? b;
  }
  if (a.who !== b.who) {
    return a;
  }
  const {refused: _, ...read} = b.at > a.at ? b : a;
  const refused =
    (b.refused?.at ?? 0) > (a.refused?.at ?? 0) ? b.refused : a.refused;
  return refused && refused.at > read.at ? {...read, refused} : read;
}

/** Only what an entry may hold, whatever a TV or the file says. */
function clean(info) {
  const time = (value) => (value > 0 && Number.isFinite(value) ? value : 0);
  if (!info || typeof info.who !== 'string') {
    return undefined;
  }
  return {
    who: info.who.slice(0, 1000),
    at: time(info.at),
    ...(STATES.includes(info.state) ? {state: info.state} : {}),
    ...(time(info.until) ? {until: info.until} : {}),
    ...(count(info.used) === undefined ? {} : {used: count(info.used)}),
    ...(count(info.allowed) ? {allowed: count(info.allowed)} : {}),
    ...(time(info.refused?.at)
      ? {refused: {at: info.refused.at, status: count(info.refused.status) ?? 0}}
      : {}),
  };
}
/** The readings of the sources there are, with their present login. */
export function cleanAccounts(value, sources) {
  const accounts = {};
  for (const source of sources) {
    const info =
      source.provider === 'xtream' ? clean(Object(value)[source.id]) : undefined;
    if (info?.who === accountWho(source)) {
      accounts[source.id] = info;
    }
  }
  return accounts;
}
/** What the TV sent joins what is known; it is told what it does not have. */
export function exchangeAccounts(known, sent, sources) {
  const mine = cleanAccounts(known, sources);
  const theirs = cleanAccounts(sent, sources);
  const accounts = {};
  const newer = {};
  for (const {id} of sources) {
    const both = mergeAccount(mine[id], theirs[id]);
    if (both) {
      accounts[id] = both;
      const last = (info) => [info?.at ?? 0, info?.refused?.at ?? 0].join();
      if (last(both) !== last(theirs[id])) {
        newer[id] = both;
      }
    }
  }
  return {accounts, newer};
}

const midnight = (time) => new Date(time).setHours(0, 0, 0, 0);
const daysUntil = (time, now) =>
  Math.round((midnight(time) - midnight(now)) / DAY);
function when(time, now) {
  const date = new Date(time);
  const clock = date.toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const days = daysUntil(time, now);
  return days === 0
    ? `aujourd’hui à ${clock}`
    : days === -1
    ? `hier à ${clock}`
    : `le ${date.toLocaleDateString('fr-FR', {
        day: 'numeric',
        month: 'long',
      })} à ${clock}`;
}
const NAMES = {
  active: 'Actif',
  trial: 'Essai',
  expired: 'Expiré',
  disabled: 'Désactivé',
};
export function accountText(info, now = Date.now()) {
  const {refused} = info ?? {};
  const at = refused && when(refused.at, now);
  const failed = !refused
    ? ''
    : refused.status === 403
    ? `Relevé refusé ${at} : l’adresse internet de la maison est peut-être bloquée`
    : refused.status === 429
    ? `Trop de demandes, relevé refusé ${at}`
    : refused.status
    ? `Relevé refusé ${at}`
    : `Pas de réponse du serveur ${at}`;
  if (!info?.at) {
    return {line: 'Infos pas encore relevées', read: failed, warning: ''};
  }
  const over = !!info.until && info.until <= now;
  const state =
    info.state !== 'disabled' && over ? 'expired' : info.state ?? 'active';
  const day =
    info.until &&
    new Date(info.until).toLocaleDateString('fr-FR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  const left = info.until ? daysUntil(info.until, now) : undefined;
  const used = info.used ?? 0;
  const s = used > 1 ? 's' : '';
  return {
    line: [
      !day
        ? state === 'expired'
          ? ''
          : 'Sans date de fin'
        : state === 'expired' && over
        ? `Expiré depuis le ${day}`
        : `Expire le ${day}`,
      left !== undefined && state !== 'expired' && left >= 0
        ? left > 1
          ? `${left} jours restants`
          : left
          ? '1 jour restant'
          : 'Dernier jour'
        : '',
      info.allowed
        ? `${used} écran${s} utilisé${s} sur ${info.allowed}`
        : '',
      NAMES[state],
    ]
      .filter(Boolean)
      .join(' · '),
    read: [`Relevé ${when(info.at, now)}`, failed].filter(Boolean).join(' · '),
    warning:
      state === 'expired'
        ? 'Cet abonnement a expiré. Renouvelez-le auprès de votre fournisseur.'
        : state === 'disabled'
        ? 'Le fournisseur a désactivé cet abonnement. Contactez-le.'
        : left !== undefined && left <= 3
        ? `Cet abonnement se termine ${
            left > 1 ? `dans ${left} jours` : left ? 'demain' : 'aujourd’hui'
          }.`
        : '',
  };
}
