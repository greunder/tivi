/**
 * Favourites, history and viewing positions of each TV, for the day the app is
 * removed from it. A file of its own per TV: they are large and change often.
 */
import {createHash} from 'node:crypto';
import {
  chmodSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import {join} from 'node:path';

const list = (value) => (Array.isArray(value) ? value : []);
const table = (value) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : {};

/** Only what a TV may keep here, whatever else it sends. */
export const cleanKeepsake = (value) => ({
  favorites: list(value?.favorites).slice(0, 1000),
  history: list(value?.history).slice(0, 200),
  positions: Object.fromEntries(
    Object.entries(table(value?.positions)).slice(0, 1000),
  ),
  verdicts: table(value?.verdicts),
  choices: table(value?.choices),
  accounts: table(value?.accounts),
});
const size = ({favorites, history, positions}) =>
  favorites.length + history.length + Object.keys(positions).length;

export function keepsakes(folder) {
  // A TV chooses its own name: it never becomes a path.
  const fileOf = (tv) =>
    join(
      folder,
      `${createHash('sha256').update(String(tv)).digest('hex').slice(0, 32)}.json`,
    );
  const read = (file) => {
    try {
      return JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      return undefined;
    }
  };
  const write = (file, value) => {
    mkdirSync(folder, {recursive: true, mode: 0o700});
    writeFileSync(`${file}.new`, JSON.stringify(value), {mode: 0o600});
    chmodSync(`${file}.new`, 0o600);
    renameSync(`${file}.new`, file);
  };
  const all = () => {
    try {
      return readdirSync(folder)
        .filter((name) => /^[0-9a-f]{32}(\.before)?\.json$/.test(name))
        .map((name) => ({id: name.slice(0, -5), ...read(join(folder, name))}))
        .filter(({kept}) => kept);
    } catch {
      return [];
    }
  };
  return {
    /** `space`: whose playlists they are; nobody else is offered them. */
    keep(tv, sent, space = '') {
      const kept = cleanKeepsake(sent);
      const file = fileOf(tv.id);
      const before = read(file);
      // An emptied TV does not take what it had with it.
      if (before?.kept && size(kept) * 2 < size(before.kept)) {
        write(file.replace(/\.json$/, '.before.json'), before);
      }
      if (size(kept) || before) {
        write(file, {name: tv.name, at: Date.now(), space, kept});
      }
    },
    move(id, space) {
      const file = fileOf(id);
      for (const one of [file, file.replace(/\.json$/, '.before.json')]) {
        const saved = read(one);
        if (saved) {
          write(one, {...saved, space});
        }
      }
    },
    offers: (space = '') =>
      all()
        .filter((entry) => (entry.space ?? '') === space)
        .map(({id, name, at, kept}) => ({
          id,
          name: String(name ?? ''),
          at: Number(at) || 0,
          favorites: kept.favorites.length,
          titles: Object.keys(kept.positions).length,
        }))
        .filter(({favorites, titles}) => favorites + titles)
        .sort((a, b) => b.at - a.at)
        .slice(0, 10),
    get: (id, space = '') =>
      all().find(
        (entry) => entry.id === String(id) && (entry.space ?? '') === space,
      )?.kept,
  };
}
