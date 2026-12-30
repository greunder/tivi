/**
 * Reads a remote file through one connection that keeps running forward.
 * Providers count connections and take half a second to open one, so the
 * picture and the sound share this window instead of each asking anew.
 */
const KEEP = 20 * 1024 * 1024;
/** Closer than this it is quicker to read on than to open a connection. */
const NEAR = 6 * 1024 * 1024;
const RETRIES = 5;
/** Before anything of the film came: the player has its own attempts. */
const FIRST_RETRIES = 1;
/** Asking again changes nothing, and may turn a short ban into a long one. */
const REFUSALS = [401, 403, 429];
/** Asked for at once through the app: small enough for a TV's memory. */
const BLOCK = 3 * 1024 * 1024;
/** After a jump a little is often enough, such as the index of the film. */
const FIRST_BLOCK = 256 * 1024;
/** The start of the file is needed again once its index was read. */
const HEAD = 4 * 1024 * 1024;
/**
 * Servers the page may not read, as they do not allow other origins. The app
 * reads them instead, in blocks. True once known, false when the page can.
 */
const refused = new Map<string, boolean>();
/**
 * Whether the app can hand the film of such a server straight to the page, at
 * an address of this device: far quicker than blocks. Unknown until tried.
 */
const handed = new Map<string, boolean>();
const originOf = (url: string) => {
  try {
    return new URL(url).origin;
  } catch {
    return url;
  }
};
const hasShell = () =>
  typeof window !== 'undefined' && 'ReactNativeWebView' in window;

/** The film did not arrive: its server or the network is at fault, not its format. */
export class SourceError extends Error {
  constructor(
    message: string,
    /** What the server answered, when it did. */
    readonly status?: number,
  ) {
    super(message);
  }
}
const isRefusal = (error: unknown): error is SourceError =>
  error instanceof SourceError && REFUSALS.includes(error.status ?? 0);

const sleep = (ms: number) =>
  new Promise<void>((done) => setTimeout(() => done(), ms));

export class FileReader {
  private chunks: Uint8Array[] = [];
  private from = 0;
  private to = 0;
  private size = 0;
  /** The beginning of the file, kept while the reader is elsewhere. */
  private head: Uint8Array[] = [];
  private stream?: Pick<ReadableStreamDefaultReader<Uint8Array>, 'read'>;
  private request?: AbortController;
  private turn: Promise<unknown> = Promise.resolve();
  private closed = false;
  /** The server refused the film: nothing more is asked of it. */
  private refusal?: SourceError;
  /** Sees every byte that arrives, with its place in the file. */
  watch?: (offset: number, data: Uint8Array) => void;
  /** Connections opened so far, for the log. */
  opened = 0;
  /** Bytes received so far, for the log. */
  received = 0;
  /** Where the app hands this film to the page. */
  private address = '';
  /** Milliseconds spent on the blocks asked through the app. */
  private asking = 0;
  private asked = 0;
  /** What those blocks were spent on, for the log. */
  readonly times = {blocks: 0, waited: 0, carried: 0, passed: 0};
  /** How long the server took to begin, each time it was asked anew. */
  readonly answers: number[] = [];

  constructor(
    private url: string,
    private ask: typeof fetch = (input, init) => fetch(input, init),
    private shell = hasShell,
  ) {}

  async getSize() {
    await this.enter(() => (this.size ? undefined : this.open(0)));
    return this.size;
  }
  /** How fast the app itself brings the film, when the page cannot read it. */
  get relayed() {
    if (this.address && !this.asking) {
      return ', handed on by the app';
    }
    return this.asking
      ? `, by the app at ${((this.asked * 8) / this.asking / 1000).toFixed(
          1,
        )} Mb/s`
      : '';
  }
  read(start: number, end: number) {
    return this.enter(() => this.take(start, end));
  }
  dispose() {
    this.closed = true;
    this.halt();
    this.leave();
    this.chunks = [];
    this.head = [];
  }

  private leave() {
    if (this.address) {
      const headers = {'x-vega-film': this.address};
      this.address = '';
      void this.ask(this.url, {headers}).catch(() => undefined);
    }
  }

  private halt() {
    this.request?.abort();
    if (refused.get(originOf(this.url)) && this.stream && !this.address) {
      // The app may be reading ahead: one connection at a time.
      void this.ask(this.url, {headers: {'x-vega-block': 'stop'}}).catch(
        () => undefined,
      );
    }
  }
  /** One read at a time: they all move the same window. */
  private enter<T>(task: () => T | Promise<T>): Promise<T> {
    const next = this.turn.then(task, task);
    this.turn = next.catch(() => undefined);
    return next;
  }
  /** One block of the file, read by the app. */
  private async block(
    at: number,
    length: number,
    ahead: number,
    signal: AbortSignal,
  ) {
    const begun = performance.now();
    const reply = await this.ask(this.url, {
      headers: {
        Range: `bytes=${at}-${at + length - 1}`,
        'x-vega-block': String(ahead),
      },
      signal,
    });
    const range = reply.headers.get('content-range') ?? '';
    if (reply.status !== 206) {
      throw new SourceError(
        `The server answered ${reply.status}`,
        reply.status,
      );
    }
    this.size = Number(/\/(\d+)$/.exec(range)?.[1]) || this.size;
    if (!this.size) {
      throw new Error('The server does not tell the size of the film');
    }
    const data = new Uint8Array(await reply.arrayBuffer());
    const took = performance.now() - begun;
    this.asking += took;
    // Told by the app; what is left is the way into the page.
    const [waited, carried, left] = (reply.headers.get('x-vega-took') ?? '')
      .split(',')
      .map(Number);
    if (left >= 0) {
      this.times.blocks++;
      this.times.waited += waited;
      this.times.carried += carried;
      this.times.passed += Math.max(0, took - left);
    }
    this.asked += data.length;
    return data;
  }
  /** Blocks one after the other, larger and larger while the film is read on. */
  private async blocks(at: number, need: number, signal: AbortSignal) {
    let length = Math.min(BLOCK, Math.max(FIRST_BLOCK, need));
    const ask = () => {
      const following = Math.min(BLOCK, length * 2);
      // The app goes straight on with the next block, on the same connection.
      const block = this.block(at, length, reads > 0 ? following : 0, signal);
      length = following;
      return block;
    };
    let reads = 0;
    let next: Promise<Uint8Array> | undefined = Promise.resolve(await ask());
    return {
      read: async () => {
        if (!next && at < this.size) {
          next = ask();
        }
        const value = await next;
        next = undefined;
        if (!value?.length) {
          return {done: true as const, value: undefined};
        }
        at += value.length;
        // Ahead of its use, once it is clear that the film is read on.
        if (++reads > 1 && at < this.size) {
          next = ask();
          next.catch(() => undefined);
        }
        return {done: false as const, value};
      },
    };
  }
  private async open(at: number, need = 0) {
    if (this.refusal) {
      throw this.refusal;
    }
    const origin = originOf(this.url);
    this.halt();
    if (this.from === 0 && this.to > 0 && this.to <= HEAD) {
      this.head = this.chunks;
    }
    this.chunks = [];
    this.from = this.to = at;
    for (let attempt = 0; ; attempt++) {
      if (this.closed) {
        throw new Error('Closed');
      }
      const request = (this.request = new AbortController());
      try {
        this.opened++;
        const relayed = refused.get(origin) && this.shell();
        if (relayed && handed.get(origin) !== false && !this.address) {
          const reply = await this.ask(this.url, {
            headers: {'x-vega-film': 'open'},
            signal: request.signal,
          });
          this.address = reply.ok ? await reply.text() : '';
          if (this.closed) {
            this.leave();
            throw new Error('Closed');
          }
          if (!this.address) {
            handed.set(origin, false);
          }
        }
        if (relayed && !this.address) {
          this.stream = await this.blocks(at, need, request.signal);
          return;
        }
        const begun = performance.now();
        const reply = await this.ask(this.address || this.url, {
          // The mark asks the page's network bridge for a plain, direct read.
          headers: {Range: `bytes=${at}-`, 'x-vega-stream': '1'},
          signal: request.signal,
        });
        this.answers.push(
          Number(reply.headers.get('x-vega-took')) || performance.now() - begun,
        );
        const total = /\/(\d+)$/.exec(reply.headers.get('content-range') ?? '');
        if (reply.status === 206 || (reply.ok && at === 0)) {
          this.size =
            Number(total?.[1]) ||
            this.size ||
            at + Number(reply.headers.get('content-length'));
          if (!this.size || !reply.body) {
            throw new Error('The server does not tell the size of the film');
          }
          if (this.address) {
            handed.set(origin, true);
          } else {
            refused.set(origin, false);
          }
          this.stream = reply.body.getReader();
          return;
        }
        request.abort();
        throw new SourceError(
          `The server answered ${reply.status}`,
          reply.status,
        );
      } catch (error) {
        if (isRefusal(error)) {
          this.leave();
          throw (this.refusal = error);
        }
        if (this.address && !this.closed) {
          // Another film may have taken its place: a new address, next time.
          this.leave();
          if (!handed.get(origin)) {
            // It never worked for this server: the old way, at once.
            handed.set(origin, false);
            continue;
          }
        }
        // The page never read this server: ask through the app, at once.
        if (
          !this.closed &&
          error instanceof TypeError &&
          !refused.has(origin) &&
          this.shell()
        ) {
          refused.set(origin, true);
          continue;
        }
        if (this.closed || attempt >= (this.size ? RETRIES : FIRST_RETRIES)) {
          // Perhaps the network was down: the page has its chance next time.
          if (refused.get(origin) && !this.size) {
            refused.delete(origin);
          }
          throw new SourceError(
            error instanceof Error ? error.message : String(error),
            error instanceof SourceError ? error.status : undefined,
          );
        }
        await sleep(400 * 2 ** attempt);
      }
    }
  }
  private async pull() {
    try {
      const {done, value} = await this.stream!.read();
      if (!done) {
        this.received += value.length;
        this.watch?.(this.to, value);
        this.chunks.push(value);
        this.to += value.length;
        while (
          this.chunks.length > 1 &&
          this.to - this.from - this.chunks[0].length > KEEP
        ) {
          this.from += this.chunks.shift()!.length;
        }
        return true;
      }
    } catch (error) {
      if (isRefusal(error)) {
        this.refusal = error;
      }
      if (this.closed || this.refusal) {
        throw error;
      }
    }
    return false;
  }
  /** Goes on after data that is already here. */
  private async resume(
    chunks: Uint8Array[],
    from: number,
    to: number,
    need: number,
  ) {
    if (to < this.size || !this.size) {
      await this.open(to, need);
    }
    this.chunks = [...chunks];
    this.from = from;
    this.to = to;
  }
  private async take(start: number, end: number): Promise<Uint8Array> {
    if (!this.stream || start < this.from || start > this.to + NEAR) {
      const known = this.head.reduce((sum, chunk) => sum + chunk.length, 0);
      if (start < known) {
        await this.resume(this.head, 0, known, end - known);
      } else {
        await this.open(start, end - start);
      }
    }
    let idle = 0;
    while (this.to < end) {
      if (await this.pull()) {
        idle = 0;
      } else if (++idle > RETRIES) {
        throw new SourceError('The film stopped arriving');
      } else {
        // Cut short, as servers do with a paused film: go on from there.
        await this.resume(this.chunks, this.from, this.to, end - this.to);
      }
    }
    const data = new Uint8Array(end - start);
    let at = this.from;
    for (const chunk of this.chunks) {
      const stop = at + chunk.length;
      if (stop > start && at < end) {
        const part = chunk.subarray(
          Math.max(0, start - at),
          Math.min(chunk.length, end - at),
        );
        data.set(part, Math.max(0, at - start));
      }
      at = stop;
      if (at >= end) {
        break;
      }
    }
    return data;
  }
}
