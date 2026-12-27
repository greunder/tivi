/**
 * Reads a remote file through one connection that keeps running forward.
 * Providers count connections and take half a second to open one, so the
 * picture and the sound share this window instead of each asking anew.
 */
const KEEP = 20 * 1024 * 1024;
/** Closer than this it is quicker to read on than to open a connection. */
const NEAR = 6 * 1024 * 1024;
const RETRIES = 5;

/** The film did not arrive: its server or the network is at fault, not its format. */
export class SourceError extends Error {}

const sleep = (ms: number) =>
  new Promise<void>((done) => setTimeout(() => done(), ms));

export class FileReader {
  private chunks: Uint8Array[] = [];
  private from = 0;
  private to = 0;
  private size = 0;
  private stream?: ReadableStreamDefaultReader<Uint8Array>;
  private request?: AbortController;
  private turn: Promise<unknown> = Promise.resolve();
  private closed = false;
  /** Sees every byte that arrives, with its place in the file. */
  watch?: (offset: number, data: Uint8Array) => void;
  /** Connections opened so far, for the log. */
  opened = 0;

  constructor(
    private url: string,
    private ask: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  async getSize() {
    await this.enter(() => (this.size ? undefined : this.open(0)));
    return this.size;
  }
  read(start: number, end: number) {
    return this.enter(() => this.take(start, end));
  }
  dispose() {
    this.closed = true;
    this.request?.abort();
    this.chunks = [];
  }

  /** One read at a time: they all move the same window. */
  private enter<T>(task: () => T | Promise<T>): Promise<T> {
    const next = this.turn.then(task, task);
    this.turn = next.catch(() => undefined);
    return next;
  }
  private async open(at: number) {
    this.request?.abort();
    this.chunks = [];
    this.from = this.to = at;
    for (let attempt = 0; ; attempt++) {
      if (this.closed) {
        throw new Error('Closed');
      }
      const request = (this.request = new AbortController());
      try {
        this.opened++;
        const reply = await this.ask(this.url, {
          // The mark asks the page's network bridge for a plain, direct read.
          headers: {Range: `bytes=${at}-`, 'x-vega-stream': '1'},
          signal: request.signal,
        });
        const total = /\/(\d+)$/.exec(reply.headers.get('content-range') ?? '');
        if (reply.status === 206 || (reply.ok && at === 0)) {
          this.size =
            Number(total?.[1]) ||
            this.size ||
            at + Number(reply.headers.get('content-length'));
          if (!this.size || !reply.body) {
            throw new Error('The server does not tell the size of the film');
          }
          this.stream = reply.body.getReader();
          return;
        }
        request.abort();
        throw new Error(`The server answered ${reply.status}`);
      } catch (error) {
        if (this.closed || attempt >= RETRIES) {
          throw new SourceError(
            error instanceof Error ? error.message : String(error),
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
      if (this.closed) {
        throw error;
      }
    }
    return false;
  }
  private async take(start: number, end: number): Promise<Uint8Array> {
    if (!this.stream || start < this.from || start > this.to + NEAR) {
      await this.open(start);
    }
    let idle = 0;
    while (this.to < end) {
      if (await this.pull()) {
        idle = 0;
      } else if (++idle > RETRIES) {
        throw new SourceError('The film stopped arriving');
      } else {
        // Cut short, as servers do with a paused film: go on from there.
        const {chunks, from, to} = this;
        await this.open(to);
        this.chunks = chunks;
        this.from = from;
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
