/**
 * What the page of the gateway may ask about playlists and settings. Shared by
 * the gateway of a computer and the one inside the TV app.
 */
import {
  changeHidden,
  channelName,
  cleanSettings,
  cleanSource,
  KINDS,
} from './settings.mjs';

/** One request at a time for each subscription, however often it is pressed. */
const reading = new Map();
function subscription(lists, source) {
  const one = `${source.url} ${source.username}`;
  if (!reading.has(one)) {
    reading.set(
      one,
      lists.readSubscription(source).finally(() => reading.delete(one)),
    );
  }
  return reading.get(one);
}

/** Said to the page as it is, with this HTTP status. */
export class Refusal extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const hostOf = (url) => {
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
};

/**
 * @param {() => object} read the settings now
 * @param {(settings: object) => unknown} change saves the next ones
 * @param {object} lists from `createLists`
 * @param {object} more `learn` keeps what a provider said of a subscription,
 *   `ask` does what a page asks of a provider, and says what went wrong
 */
export function createActions(
  read,
  change,
  lists,
  {learn = () => {}, ask = (source, work) => work()} = {},
) {
  const sourceOf = (id) => {
    const source = read().sources.find((other) => other.id === id);
    if (!source) {
      throw new Refusal(404, 'Cette source n’existe plus.');
    }
    return source;
  };
  /**
   * An empty password means: the one already saved. It only ever goes to the
   * server it was typed for, or the page could have it sent anywhere.
   */
  const complete = (sent) => {
    const kept = read().sources.find(({id}) => id === sent?.id);
    const source = cleanSource({
      ...sent,
      // The page is not told the address of a playlist: it holds the login.
      url:
        sent?.url ||
        (kept?.provider === 'm3u' && sent?.provider === 'm3u' ? kept.url : ''),
      password: sent?.password || kept?.password,
      hidden: kept?.hidden,
    });
    if (
      source.password &&
      !sent.password &&
      hostOf(source.url) !== hostOf(kept.url)
    ) {
      throw new Refusal(
        400,
        'Le serveur a changé : retapez aussi le mot de passe.',
      );
    }
    return source;
  };
  const kindOf = (value) => {
    if (!KINDS.includes(value)) {
      throw new Refusal(400, 'Demande illisible.');
    }
    return value;
  };

  return {
    async source(sent) {
      const source = complete(sent.source);
      const settings = read();
      const at = settings.sources.findIndex(({id}) => id === source.id);
      const sources = [...settings.sources];
      sources.splice(at < 0 ? sources.length : at, at < 0 ? 0 : 1, source);
      await change({
        ...settings,
        sources,
        activeId: settings.activeId || source.id,
      });
    },
    async 'source/check'(sent) {
      const source = complete(sent.source);
      const {text} = await ask(source, () => lists.check(source));
      return {text};
    },
    async 'source/account'({id}) {
      const source = sourceOf(id);
      await learn(source, await ask(source, () => subscription(lists, source)));
    },
    async 'source/delete'({id}) {
      sourceOf(id);
      const settings = read();
      const sources = settings.sources.filter((source) => source.id !== id);
      await change({
        ...settings,
        sources,
        activeId:
          settings.activeId === id ? sources[0]?.id ?? '' : settings.activeId,
      });
    },
    async active({id}) {
      await change({...read(), activeId: sourceOf(id).id});
    },
    async categories({id, kind}) {
      const source = sourceOf(id);
      kindOf(kind);
      return {
        categories: await ask(source, () => lists.categories(source, kind)),
      };
    },
    async titles({id, kind, category}) {
      const source = sourceOf(id);
      kindOf(kind);
      return ask(source, () => lists.titles(source, kind, String(category)));
    },
    async channels({id}) {
      const source = sourceOf(id);
      const channels = await ask(source, () => lists.channels(source));
      return {
        channels:
          source.provider === 'm3u'
            ? channels.map((channel) => ({
                ...channel,
                id: channelName(channel.id),
              }))
            : channels,
      };
    },
    /** `part` is a kind of category, or "channels". */
    async hidden({id, part, remove, restore}) {
      const source = sourceOf(id);
      if (part !== 'channels') {
        kindOf(part);
      }
      const list = (value) => (Array.isArray(value) ? value : []);
      let [out, back] = [list(remove), list(restore)];
      if (part === 'channels' && source.provider === 'm3u') {
        const known = new Map(
          [
            ...(source.hidden?.channels ?? []),
            ...(out.length
              ? await ask(source, () => lists.channels(source))
              : []),
          ].map((channel) => [channelName(channel.id), channel.id]),
        );
        out = out
          .filter((channel) => known.has(channel?.id))
          .map((channel) => ({...channel, id: known.get(channel.id)}));
        back = back.map((name) => known.get(name)).filter(Boolean);
      }
      const next = changeHidden(source, part, out, back);
      await change({
        ...read(),
        sources: read().sources.map((other) =>
          other.id === id ? next : other,
        ),
      });
    },
    async tmdb({enabled, language, key}) {
      const apiKey = String(key ?? '').trim() || read().tmdb.apiKey;
      if (enabled && !apiKey) {
        throw new Refusal(400, 'Collez d’abord votre clé ou votre jeton TMDB.');
      }
      if (apiKey && key) {
        await lists.checkTmdb(apiKey);
      }
      await change(
        cleanSettings({...read(), tmdb: {enabled, language, apiKey}}),
      );
    },
    async preferences({preferences}) {
      await change(
        cleanSettings({
          ...read(),
          preferences: {...read().preferences, ...preferences},
        }),
      );
    },
  };
}
