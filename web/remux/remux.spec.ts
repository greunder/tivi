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

test('a server the page may not read is read in blocks by the app', async () => {
  const film = Uint8Array.from({length: 7_000_000}, (_, i) => i % 251);
  const asked: string[] = [];
  let shut = 0;
  const ask = (async (_url: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>;
    if (headers['x-vega-film']) {
      return {ok: false};
    }
    if (!headers['x-vega-block']) {
      shut++;
      throw new TypeError('Failed to fetch');
    }
    const [from, to] = headers.Range.match(/\d+/g)!.map(Number);
    asked.push(headers.Range);
    const data = film.slice(from, to + 1);
    return {
      status: 206,
      headers: new Headers({
        'content-range': `bytes ${from}-${from + data.length - 1}/${
          film.length
        }`,
      }),
      arrayBuffer: async () => data.buffer,
    };
  }) as unknown as typeof fetch;
  const url = 'http://shut.test/film.mp4';
  const reader = new FileReader(url, ask, () => true);
  expect(await reader.getSize()).toBe(film.length);
  expect(shut).toBe(1);
  const across = await reader.read(3_145_700, 3_145_800);
  expect([...across]).toEqual([...film.slice(3_145_700, 3_145_800)]);
  // The end of the file, then back to its beginning.
  expect((await reader.read(6_999_990, 7_000_000))[9]).toBe(6_999_999 % 251);
  expect((await reader.read(0, 4))[3]).toBe(3);
  // Small steps after a jump, then larger ones; the beginning is not read again.
  expect(asked.filter((range) => range.startsWith('bytes=0-'))).toHaveLength(1);
  expect(asked[0]).toBe('bytes=0-262143');
  reader.dispose();
  // Known for the next film, which loses no time.
  const second = new FileReader(url, ask, () => true);
  await second.getSize();
  expect(shut).toBe(1);
  second.dispose();
});

/** A server closed to the page, and an app that hands its films on, or tries to. */
const handing = (host: string, works: () => boolean, open = true) => {
  const film = Uint8Array.from({length: 400_000}, (_, i) => i % 251);
  const log: string[] = [];
  let given = 0;
  const ask = (async (url: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>;
    const from = Number(/\d+/.exec(headers.Range ?? '')?.[0]);
    const head = new Headers({
      'content-range': `bytes ${from}-399999/400000`,
    });
    if (headers['x-vega-film'] === 'open') {
      log.push('open');
      return {ok: open, text: async () => `http://127.0.0.1:1/${++given}`};
    }
    if (headers['x-vega-film']) {
      log.push(`close ${headers['x-vega-film'].slice(-1)}`);
      throw new TypeError('Failed to fetch');
    }
    if (headers['x-vega-block']) {
      log.push('block');
      const data = film.slice(
        from,
        Number(/-(\d+)/.exec(headers.Range)![1]) + 1,
      );
      return {status: 206, headers: head, arrayBuffer: async () => data.buffer};
    }
    if (url.includes(host)) {
      log.push('page');
      throw new TypeError('Failed to fetch');
    }
    log.push(`local ${from}`);
    if (!works()) {
      return {ok: false, status: 404, headers: new Headers()};
    }
    let left: Uint8Array | undefined = film.slice(from);
    const read = async () => {
      const value = left;
      left = undefined;
      return {done: !value, value};
    };
    return {
      ok: true,
      status: 206,
      headers: head,
      body: {getReader: () => ({read})},
    };
  }) as unknown as typeof fetch;
  return {
    log,
    film,
    reader: () => new FileReader(`http://${host}/a.mkv`, ask, () => true),
  };
};

test('the app hands on the film of a server closed to the page, without blocks', async () => {
  const {log, film, reader} = handing('handed.test', () => true);
  const first = reader();
  expect(await first.getSize()).toBe(400_000);
  expect([...(await first.read(390_000, 390_005))]).toEqual([
    ...film.slice(390_000, 390_005),
  ]);
  expect(first.relayed).toBe(', handed on by the app');
  first.dispose();
  expect(log).toEqual(['page', 'open', 'local 0', 'close 1']);
  const second = reader();
  await second.getSize();
  second.dispose();
  expect(log.slice(4)).toEqual(['open', 'local 0', 'close 2']);
});

test('blocks still serve when the app cannot hand the film on', async () => {
  const older = handing('older.test', () => true, false);
  const one = older.reader();
  expect(await one.getSize()).toBe(400_000);
  one.dispose();
  expect(older.log.slice(0, 3)).toEqual(['page', 'open', 'block']);
  const broken = handing('broken.test', () => false);
  const two = broken.reader();
  expect(await two.getSize()).toBe(400_000);
  two.dispose();
  expect(broken.log.slice(0, 5)).toEqual([
    'page',
    'open',
    'local 0',
    'close 1',
    'block',
  ]);
});

test('a film whose address was taken asks for a new one', async () => {
  let works = true;
  const {log, reader} = handing('taken.test', () => works);
  const film = reader();
  await film.getSize();
  works = false;
  const again = film.read(0, 10).then(() => film.read(300_000, 300_010));
  await again;
  film.dispose();
  // The rest of the film was already here: only a new film asks anew.
  works = false;
  const next = reader();
  const size = next.getSize();
  setTimeout(() => (works = true), 100);
  expect(await size).toBe(400_000);
  next.dispose();
  expect(log.filter((what) => what === 'open').length).toBeGreaterThan(2);
  expect(log).not.toContain('block');
});

describe('what a real server is asked for', () => {
  let server: import('node:http').Server;
  let asked = 0;
  let answer: (
    n: number,
    reply: import('node:http').ServerResponse,
    from: number,
  ) => void;
  let url = '';
  beforeAll(async () => {
    const http = require('node:http') as typeof import('node:http');
    server = http.createServer((request, reply) => {
      const from = Number(/\d+/.exec(String(request.headers.range)) ?? 0);
      answer(++asked, reply, from);
    });
    await new Promise<void>((done) =>
      server.listen(0, '127.0.0.1', () => done()),
    );
    const {port} = server.address() as {port: number};
    url = `http://127.0.0.1:${port}/film.mkv`;
  });
  afterAll(() => new Promise((done) => server.close(done)));
  beforeEach(() => (asked = 0));
  const film = (reply: import('node:http').ServerResponse, from: number) => {
    reply.writeHead(206, {'content-range': `bytes ${from}-999/1000`});
    return reply;
  };

  test.each([401, 403, 429])('one request, then none, on %i', async (code) => {
    answer = (_, reply) => reply.writeHead(code).end();
    const reader = new FileReader(url, fetch);
    await expect(reader.getSize()).rejects.toMatchObject({status: code});
    await expect(reader.read(0, 10)).rejects.toMatchObject({status: code});
    await expect(reader.read(500, 510)).rejects.toMatchObject({status: code});
    expect(asked).toBe(1);
    reader.dispose();
  });

  test('a refusal in the middle of a film stops there too', async () => {
    answer = (n, reply, from) =>
      n === 1
        ? film(reply, from).write(new Uint8Array(100), () => reply.destroy())
        : reply.writeHead(403).end();
    const reader = new FileReader(url, fetch);
    await expect(reader.read(0, 400)).rejects.toMatchObject({status: 403});
    await expect(reader.read(0, 400)).rejects.toMatchObject({status: 403});
    expect(asked).toBe(2);
    reader.dispose();
  });

  test('a real cut is mended without a word', async () => {
    answer = (n, reply, from) =>
      n < 3
        ? film(reply, from).write(new Uint8Array(100), () => reply.destroy())
        : film(reply, from).end(new Uint8Array(1000 - from));
    const reader = new FileReader(url, fetch);
    expect((await reader.read(0, 400))?.length).toBeGreaterThanOrEqual(400);
    expect(asked).toBeLessThanOrEqual(4);
    reader.dispose();
  });

  test('a failing server is asked twice at most before a film', async () => {
    answer = (_, reply) => reply.writeHead(500).end();
    const reader = new FileReader(url, fetch);
    await expect(reader.getSize()).rejects.toThrow('500');
    expect(asked).toBeLessThanOrEqual(2);
    reader.dispose();
  });
});
