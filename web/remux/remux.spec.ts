import {FileReader} from './file-reader';
import {PictureWriter} from './picture-writer';

/** Reads back what a fragment says about its samples. */
const read = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer);
  const text = String.fromCharCode(...bytes);
  const trun = text.indexOf('trun') + 4;
  const tfdt = text.indexOf('tfdt') + 4;
  const count = view.getUint32(trun + 4);
  let decode = view.getUint32(tfdt + 8);
  const samples = [];
  for (let i = 0; i < count; i++) {
    const at = trun + 12 + i * 16;
    samples.push({
      decode,
      size: view.getUint32(at + 4),
      key: view.getUint32(at + 8) === 0x02000000,
      shown: decode + view.getInt32(at + 12),
    });
    decode += view.getUint32(at);
  }
  return {samples, end: decode, data: view.getUint32(trun + 8)};
};

test('a long group of pictures is written in pieces of about a second', () => {
  const writer = new PictureWriter(1000);
  const fragments: Uint8Array[] = [];
  // Ten seconds at 25 pictures each, decoded as I P B B P B B, one key frame.
  const order = [0];
  for (let i = 3; i <= 249; i += 3) {
    order.push(i, i - 2, i - 1);
  }
  let early = 0;
  order.forEach((n, i) => {
    fragments.push(
      ...writer.add({
        data: new Uint8Array([n]),
        timestamp: n / 25,
        key: i === 0,
      }),
    );
    if (i === 60) {
      early = fragments.length;
    }
  });
  fragments.push(...writer.end());
  expect(early).toBeGreaterThan(0);
  const parts = fragments.map(read);
  const samples = parts.flatMap((part) => part.samples);
  expect(samples).toHaveLength(order.length);
  expect(samples.map(({shown}) => shown)).toEqual(order.map((n) => n * 40));
  expect(samples.filter(({key}) => key)).toHaveLength(1);
  parts.slice(1).forEach((part, i) => {
    expect(part.samples[0].decode).toBe(parts[i].end);
  });
  // The data offset points at the first picture's bytes.
  expect(fragments[0][parts[0].data]).toBe(0);
});

test('one connection serves both readers and goes on after a cut', async () => {
  const film = Uint8Array.from({length: 1000}, (_, i) => i % 251);
  const asked: string[] = [];
  const ask = (async (_url: string, init: {headers: {Range: string}}) => {
    const range = init.headers.Range;
    asked.push(range);
    const from = Number(/\d+/.exec(range)![0]);
    // The first answer breaks off after 300 bytes.
    const stop = asked.length === 1 ? 300 : 1000;
    let at = from;
    return {
      status: 206,
      ok: true,
      headers: new Map([['content-range', `bytes ${from}-999/1000`]]),
      body: {
        getReader: () => ({
          read: async () => {
            if (at >= stop) {
              return {done: true};
            }
            const value = film.slice(at, at + 100);
            at += value.length;
            return {done: false, value};
          },
        }),
      },
    };
  }) as unknown as typeof fetch;
  const reader = new FileReader('http://tv.test/film.mkv', ask);
  expect(await reader.getSize()).toBe(1000);
  const [picture, sound] = await Promise.all([
    reader.read(250, 420),
    reader.read(10, 40),
  ]);
  expect([...picture]).toEqual([...film.slice(250, 420)]);
  expect([...sound]).toEqual([...film.slice(10, 40)]);
  expect(asked).toEqual(['bytes=0-', 'bytes=300-']);
});
