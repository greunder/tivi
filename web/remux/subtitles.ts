/**
 * Finds the subtitles of a Matroska film in the bytes that pass by for the
 * picture and the sound: the library used for those leaves them out, and a
 * connection of their own would cost the viewer one of the few allowed.
 */
export interface SubtitleChoice {
  id: number;
  /** ISO 639-2 code or BCP 47 tag, "und" when the file does not say. */
  language: string;
  name: string;
  codec: string;
  forced: boolean;
  default: boolean;
}
export interface Cue {
  start: number;
  end: number;
  text: string;
  italic: boolean;
  /** At the top of the picture, where the film has its own text below. */
  top: boolean;
}
interface Track extends SubtitleChoice {
  compression?: {algorithm: number; prefix: Uint8Array};
  cues: Map<string, Cue>;
}

const EBML = 0x1a45dfa3;
const SEGMENT = 0x18538067;
const CLUSTER = 0x1f43b675;
const INFO = 0x1549a966;
const TRACKS = 0x1654ae6b;
const TIMESTAMP = 0xe7;
const SIMPLE_BLOCK = 0xa3;
const BLOCK_GROUP = 0xa0;
const BLOCK = 0xa1;
const BLOCK_DURATION = 0x9b;
/** What a cluster may begin with; tells it from the same bytes in a picture. */
const FIRST_IN_CLUSTER = new Set([TIMESTAMP, 0xbf, 0xec, 0xa7, 0xab]);
/** Elements read whole; anything longer is not what it claims to be. */
const LONGEST = 4 * 1024 * 1024;
/** Shown this long when the file gives no duration. */
const UNTIMED = 5;

const TEXT = /^S_(TEXT\/)?(UTF8|ASCII|ASS|SSA|WEBVTT)$/;

const utf8 = new TextDecoder();

/** Length of a variable-size number from its first byte; 0 when invalid. */
const widthOf = (byte: number) => (byte ? Math.clz32(byte) - 23 : 0);
function idAt(data: Uint8Array, at: number) {
  const width = widthOf(data[at]);
  if (!width || width > 4 || at + width > data.length) {
    return undefined;
  }
  let id = 0;
  for (let i = 0; i < width; i++) {
    id = id * 256 + data[at + i];
  }
  return {id, width};
}
/** A size; Infinity when the writer did not know it. */
function sizeAt(data: Uint8Array, at: number) {
  const width = widthOf(data[at]);
  if (!width || at + width > data.length) {
    return undefined;
  }
  let size = data[at] & (0xff >> width);
  let unknown = size === 0xff >> width;
  for (let i = 1; i < width; i++) {
    size = size * 256 + data[at + i];
    unknown = unknown && data[at + i] === 0xff;
  }
  return {size: unknown ? Infinity : size, width};
}
const numberOf = (data: Uint8Array) =>
  data.reduce((sum, byte) => sum * 256 + byte, 0);
const textOf = (data: Uint8Array) => utf8.decode(data).replace(/\0+$/, '');

/** The elements directly inside one that was read whole. */
function* children(data: Uint8Array): Generator<[number, Uint8Array]> {
  let at = 0;
  while (at < data.length) {
    const id = idAt(data, at);
    const size = id && sizeAt(data, at + id.width);
    if (!id || !size) {
      return;
    }
    const from = at + id.width + size.width;
    at = from + size.size;
    yield [id.id, data.subarray(from, at)];
  }
}

function trackOf(entry: Uint8Array): Track | undefined {
  const track: Track = {
    id: 0,
    language: 'eng',
    name: '',
    codec: '',
    forced: false,
    default: true,
    cues: new Map(),
  };
  let type = 0;
  for (const [id, data] of children(entry)) {
    if (id === 0xd7) {
      track.id = numberOf(data);
    } else if (id === 0x83) {
      type = numberOf(data);
    } else if (id === 0x86) {
      track.codec = textOf(data);
    } else if (id === 0x22b59c) {
      track.language = textOf(data) || 'und';
    } else if (id === 0x536e) {
      track.name = textOf(data);
    } else if (id === 0x88) {
      track.default = numberOf(data) === 1;
    } else if (id === 0x55aa) {
      track.forced = numberOf(data) === 1;
    } else if (id === 0x6d80) {
      for (const [, encoding] of children(data)) {
        for (const [kind, settings] of children(encoding)) {
          if (kind === 0x5034) {
            const compression = {algorithm: 0, prefix: new Uint8Array(0)};
            for (const [what, value] of children(settings)) {
              if (what === 0x4254) {
                compression.algorithm = numberOf(value);
              } else if (what === 0x4255) {
                compression.prefix = value.slice();
              }
            }
            track.compression = compression;
          }
        }
      }
    }
  }
  return type === 17 && track.id ? track : undefined;
}

async function unpack(data: Uint8Array, track: Track) {
  const {compression} = track;
  if (!compression) {
    return data;
  }
  if (compression.algorithm === 3) {
    const whole = new Uint8Array(compression.prefix.length + data.length);
    whole.set(compression.prefix);
    whole.set(data, compression.prefix.length);
    return whole;
  }
  if (compression.algorithm === 0) {
    const stream = new Blob([data as BlobPart])
      .stream()
      .pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  throw new Error('Unknown compression');
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  nbsp: '\u00a0',
  lrm: '',
  rlm: '',
};
/** Plain lines out of SubRip, SubStation or WebVTT text. */
export function plainText(raw: string, codec: string) {
  let text = raw;
  if (/ASS|SSA/.test(codec)) {
    // ReadOrder, Layer, Style, Name, three margins, Effect, then the text.
    text = text.split(',').slice(8).join(',');
    if (/\{[^}]*\\p[1-9]/.test(text)) {
      return {text: '', italic: false, top: false};
    }
    text = text.replace(/\\N/g, '\n').replace(/\\[nh]/g, ' ');
  }
  const top = /\{[^}]*\\an[789]/.test(text);
  const italic = /^\s*(-\s*)?(<i>|\{[^}]*\\i1)/i.test(text);
  text = text
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/<\/?[a-z][^>\n]*>/gi, '')
    .replace(/&(amp|lt|gt|nbsp|lrm|rlm);/g, (_all, name) => ENTITIES[name])
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
  return {text, italic, top};
}

export class SubtitleScanner {
  private tracks = new Map<number, Track>();
  /** Bytes of an element that is not complete yet. */
  private rest = new Uint8Array(0);
  /** Where the next bytes should come from to follow on. */
  private expected = -1;
  private skip = 0;
  private synced = false;
  /** False once the file turns out to be something else. */
  private matroska = true;
  private scale = 1_000_000;
  private cluster = 0;
  private group?: {data: Uint8Array; duration?: number};

  constructor(private found: () => void) {}

  get choices(): SubtitleChoice[] {
    return [...this.tracks.values()];
  }
  static readable({codec}: SubtitleChoice) {
    return TEXT.test(codec);
  }
  /** What is said at this moment, the oldest first. */
  at(id: number, time: number): Cue[] {
    const cues: Cue[] = [];
    this.tracks.get(id)?.cues.forEach((cue) => {
      if (cue.start <= time && cue.end > time) {
        cues.push(cue);
      }
    });
    return cues.sort((a, b) => a.start - b.start);
  }

  /** Takes the bytes of the file as they arrive, from anywhere in it. */
  feed(offset: number, data: Uint8Array) {
    if (!this.matroska) {
      return;
    }
    if (offset !== this.expected) {
      this.flush();
      this.rest = new Uint8Array(0);
      this.skip = 0;
      this.synced = offset === 0;
    }
    if (offset === 0 && data.length > 3 && idAt(data, 0)?.id !== EBML) {
      this.matroska = false;
      return;
    }
    // Films without readable subtitles need no more work than this.
    if (this.tracksKnown && !this.wanted) {
      return;
    }
    this.expected = offset + data.length;
    if (this.skip >= data.length) {
      this.skip -= data.length;
      return;
    }
    let bytes = data.subarray(this.skip);
    this.skip = 0;
    if (this.rest.length) {
      const joined = new Uint8Array(this.rest.length + bytes.length);
      joined.set(this.rest);
      joined.set(bytes, this.rest.length);
      bytes = joined;
    }
    let at = 0;
    if (!this.synced) {
      at = this.findCluster(bytes);
      if (at < 0) {
        this.rest = bytes.slice(Math.max(0, bytes.length - 16));
        return;
      }
      this.synced = true;
    }
    at = this.parse(bytes, at);
    if (at > bytes.length) {
      this.skip = at - bytes.length;
      this.rest = new Uint8Array(0);
    } else {
      this.rest = bytes.slice(at);
    }
  }

  private tracksKnown = false;
  private get wanted() {
    return this.choices.some(SubtitleScanner.readable);
  }
  private findCluster(data: Uint8Array) {
    for (
      let at = data.indexOf(0x1f);
      at >= 0;
      at = data.indexOf(0x1f, at + 1)
    ) {
      if (idAt(data, at)?.id === CLUSTER) {
        const size = sizeAt(data, at + 4);
        const first = size && idAt(data, at + 4 + size.width);
        if (first && FIRST_IN_CLUSTER.has(first.id)) {
          return at;
        }
      }
    }
    return -1;
  }
  /** Returns where it stopped: an incomplete element, or beyond the end. */
  private parse(data: Uint8Array, from: number) {
    let at = from;
    while (at < data.length) {
      const id = idAt(data, at);
      const size = id && sizeAt(data, at + id.width);
      if (!id || !size) {
        if (data.length - at < 12) {
          return at;
        }
        // Damaged data: go on at the next cluster.
        this.synced = false;
        const next = this.findCluster(data.subarray(at + 1));
        if (next < 0) {
          return Math.max(at, data.length - 16);
        }
        this.synced = true;
        at += 1 + next;
        continue;
      }
      const body = at + id.width + size.width;
      if (id.id === SEGMENT || id.id === CLUSTER || id.id === BLOCK_GROUP) {
        // Their contents simply come next.
        this.flush();
        at = body;
        continue;
      }
      const end = body + size.size;
      if (id.id === SIMPLE_BLOCK || id.id === BLOCK) {
        const track = sizeAt(data, body);
        if (!track) {
          return at;
        }
        const known = this.tracks.get(track.size);
        if (!known || !SubtitleScanner.readable(known)) {
          at = end;
          continue;
        }
      } else if (![INFO, TRACKS, TIMESTAMP, BLOCK_DURATION].includes(id.id)) {
        at = end;
        continue;
      }
      if (size.size > LONGEST) {
        at = end;
        continue;
      }
      if (end > data.length) {
        return at;
      }
      this.element(id.id, data.subarray(body, end));
      at = end;
    }
    return at;
  }
  private element(id: number, data: Uint8Array) {
    if (id === TIMESTAMP) {
      this.cluster = numberOf(data);
    } else if (id === BLOCK) {
      this.group = {data: data.slice()};
    } else if (id === BLOCK_DURATION) {
      if (this.group) {
        this.group.duration = numberOf(data);
        this.flush();
      }
    } else if (id === SIMPLE_BLOCK) {
      this.group = {data: data.slice()};
      this.flush();
    } else if (id === INFO) {
      for (const [what, value] of children(data)) {
        if (what === 0x2ad7b1) {
          this.scale = numberOf(value) || this.scale;
        }
      }
    } else if (id === TRACKS && !this.tracksKnown) {
      for (const [what, entry] of children(data)) {
        const track = what === 0xae ? trackOf(entry) : undefined;
        if (track) {
          this.tracks.set(track.id, track);
        }
      }
      this.tracksKnown = true;
      this.found();
    }
  }
  private flush() {
    const {group} = this;
    this.group = undefined;
    if (!group) {
      return;
    }
    const number = sizeAt(group.data, 0)!;
    const track = this.tracks.get(number.size);
    const {width} = number;
    if (!track || group.data.length < width + 3) {
      return;
    }
    const relative = ((group.data[width] << 24) >> 16) | group.data[width + 1];
    const start = ((this.cluster + relative) * this.scale) / 1e9;
    const length = group.duration
      ? (group.duration * this.scale) / 1e9
      : UNTIMED;
    unpack(group.data.subarray(width + 3), track)
      .then((data) => {
        const cue = plainText(textOf(data), track.codec);
        if (cue.text) {
          track.cues.set(`${start}:${cue.text}`, {
            ...cue,
            start,
            end: start + length,
          });
        }
      })
      .catch(() => undefined);
  }
}

/**
 * The language chosen last, else only what the film itself wants shown with
 * this sound, such as the lines of a foreign character.
 */
export function chooseSubtitle(
  tracks: SubtitleChoice[],
  wanted: string | null,
  sound: string,
): number {
  if (wanted === 'off') {
    return -1;
  }
  const inWanted = tracks.filter((track) => track.language === wanted);
  const full = inWanted.find((track) => !track.forced) ?? inWanted[0];
  const forced = tracks.find(
    (track) => track.forced && track.language === sound,
  );
  return (full ?? forced)?.id ?? -1;
}
