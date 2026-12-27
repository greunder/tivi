import {
  chooseSubtitle,
  plainText,
  SubtitleScanner,
  type SubtitleChoice,
} from './subtitles';

const bytes = (...parts: (number | number[] | Uint8Array | string)[]) =>
  Uint8Array.from(
    parts.flatMap((part) =>
      typeof part === 'number'
        ? [part]
        : typeof part === 'string'
        ? [...new TextEncoder().encode(part)]
        : [...part],
    ),
  );
const element = (id: number[], ...body: Parameters<typeof bytes>) => {
  const data = bytes(...body);
  return bytes(
    id,
    0x10,
    [16, 8, 0].map((n) => (data.length >> n) & 255),
    data,
  );
};
const track = (id: number, type: number, codec: string, language: string) =>
  element(
    [0xae],
    element([0xd7], id),
    element([0x83], type),
    element([0x86], codec),
    element([0x22, 0xb5, 0x9c], language),
  );
const picture = (size: number) =>
  // Looks like the start of a cluster inside a picture.
  element(
    [0xa3],
    0x81,
    0,
    0,
    0x80,
    [0x1f, 0x43, 0xb6, 0x75],
    new Uint8Array(size),
  );
const line = (at: number, length: number, text: string) =>
  element(
    [0xa0],
    element([0xa1], 0x82, at >> 8, at & 255, 0, text),
    element([0x9b], length >> 8, length & 255),
  );
const cluster = (time: number, ...body: Uint8Array[]) =>
  element(
    [0x1f, 0x43, 0xb6, 0x75],
    element([0xe7], time >> 8, time & 255),
    ...body,
  );

const head = bytes(
  element([0x1a, 0x45, 0xdf, 0xa3], new Uint8Array(20)),
  [0x18, 0x53, 0x80, 0x67, 0x01, 255, 255, 255, 255, 255, 255, 255],
  element(
    [0x16, 0x54, 0xae, 0x6b],
    track(1, 1, 'V_MPEGH/ISO/HEVC', 'und'),
    track(2, 17, 'S_TEXT/UTF8', 'fre'),
    track(3, 17, 'S_HDMV/PGS', 'eng'),
  ),
);
const first = cluster(
  1000,
  picture(700),
  line(500, 2000, '<i>Bonjour</i>'),
  picture(900),
);
const second = cluster(
  5000,
  picture(300),
  line(0, 1000, 'À &amp; B'),
  picture(9),
);
const film = bytes(head, first, second);

const settle = () => new Promise((done) => setTimeout(done, 5));
const feed = (scanner: SubtitleScanner, from: number, step: number) => {
  for (let at = from; at < film.length; at += step) {
    scanner.feed(at, film.slice(at, at + step));
  }
};

test.each([1, 7, 64, 100000])(
  'finds the lines whatever the size of the pieces (%i)',
  async (step) => {
    const scanner = new SubtitleScanner(() => undefined);
    feed(scanner, 0, step);
    await settle();
    expect(scanner.choices.map(({id, codec}) => [id, codec])).toEqual([
      [2, 'S_TEXT/UTF8'],
      [3, 'S_HDMV/PGS'],
    ]);
    expect(scanner.at(2, 1.4)).toEqual([]);
    expect(scanner.at(2, 2)).toMatchObject([
      {text: 'Bonjour', italic: true, start: 1.5, end: 3.5},
    ]);
    expect(scanner.at(2, 5.5)).toMatchObject([{text: 'À & B'}]);
  },
);

test('goes on after a jump into the middle of a cluster', async () => {
  const scanner = new SubtitleScanner(() => undefined);
  scanner.feed(0, film.slice(0, head.length));
  feed(scanner, head.length + 400, 50);
  await settle();
  expect(scanner.at(2, 2)).toEqual([]);
  expect(scanner.at(2, 5.5)).toMatchObject([{text: 'À & B'}]);
});

test('leaves other files alone', () => {
  const scanner = new SubtitleScanner(() => undefined);
  scanner.feed(0, bytes([0, 0, 0, 24], 'ftypisom', new Uint8Array(50)));
  expect(scanner.choices).toEqual([]);
});

test('reads SubStation lines without their markup', () => {
  expect(
    plainText('3,0,Default,,0,0,0,,{\\an8\\i1}Un, deux\\Ntrois', 'S_TEXT/ASS'),
  ).toEqual({text: 'Un, deux\ntrois', italic: true, top: true});
  expect(
    plainText('3,0,Default,,0,0,0,,{\\p1}m 0 0 l 1 1', 'S_TEXT/ASS').text,
  ).toBe('');
});

test('shows the chosen language, else only forced lines', () => {
  const choice = (id: number, language: string, forced = false) =>
    ({id, language, forced} as SubtitleChoice);
  const tracks = [choice(1, 'fre', true), choice(2, 'fre'), choice(3, 'eng')];
  expect(chooseSubtitle(tracks, null, 'fre')).toBe(1);
  expect(chooseSubtitle(tracks, null, 'eng')).toBe(-1);
  expect(chooseSubtitle(tracks, 'fre', 'eng')).toBe(2);
  expect(chooseSubtitle(tracks, 'off', 'fre')).toBe(-1);
});
