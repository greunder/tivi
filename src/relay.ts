import {fromByteArray} from 'base64-js';
import type {GatewayMessage} from './gateway';
import type {PlayerCommand, PlayRequest} from './player/PlayerOverlay';
import {seekSteps} from './player/seek';
import type {Report} from './player/useVideoPlayer';

/**
 * Sends the page's web requests from React Native. The page is a packaged
 * file, so the web view refuses replies of servers without CORS headers.
 */
interface FetchMessage {
  type: 'fetch';
  id: number;
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
  binary: boolean;
  /** Only a part is wanted: a server that sends the whole file is refused. */
  part?: boolean;
  /** Bytes to fetch right after this part, before the page asks for them. */
  ahead?: number;
}

type Message =
  | FetchMessage
  | {type: 'cancel'; id: number}
  | {type: 'halt'}
  | {type: 'film'; id: number; url: string; agent?: string}
  | {type: 'filmEnd'; address: string}
  | {type: 'exit'}
  | GatewayMessage
  | ({type: 'play'} & PlayRequest)
  | ({type: 'player'} & PlayerCommand);

/** Hands a film to the page, on this device alone. See natif/film. */
interface FilmServer {
  open(url: string, headers: string): string;
  close(): void;
  status(): string;
}

interface Shell {
  film?: FilmServer | null;
  exit(): void;
  play(request: PlayRequest): void;
  command(command: PlayerCommand): void;
  gateway(message: GatewayMessage): void;
}

const CHUNK = 256 * 1024;
const TIMEOUT_MS = 180000;

/** JSON is valid JavaScript except for these two line separators. */
const literal = (value: unknown) =>
  JSON.stringify(value)
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

/**
 * The bytes received, in base64. React Native already holds them that way:
 * converting them twice took a Fire TV seconds for each block of a film.
 */
export function base64Of(request: XMLHttpRequest): string {
  const {_response: held} = request as unknown as {_response?: unknown};
  return typeof held === 'string' &&
    held &&
    /^[\w+/]+={0,2}$/.test(held.slice(-8))
    ? held
    : fromByteArray(new Uint8Array(request.response as ArrayBuffer));
}

export function parseHeaders(raw: string | null): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const line of (raw ?? '').split(/\r?\n/)) {
    const at = line.indexOf(':');
    const name = line.slice(0, at).trim().toLowerCase();
    // The page builds a Response from these; other names would throw there.
    if (at > 0 && /^[a-z0-9-]+$/.test(name)) {
      headers[name] = line
        .slice(at + 1)
        .trim()
        .replace(/[^\x20-\x7e]/g, '');
    }
  }
  return headers;
}

/** The types of React Native leave these out. */
type Request = XMLHttpRequest & {
  onload: () => void;
  onerror: () => void;
  ontimeout: () => void;
};
interface Job {
  request: Request;
  /** What is asked: the same part of the same film is not asked twice. */
  key: string;
  done?: boolean;
  failure?: string;
  /** When it was sent, when the server began to answer, and when it ended. */
  sent: number;
  answered: number;
  loaded: number;
  ended(): void;
}
const keyOf = ({url, headers}: FetchMessage) =>
  `${headers.range ?? headers.Range} ${url}`;

export function createRelay(run: (script: string) => void, shell: Shell) {
  const open = new Map<number, Job>();
  /** The block after the last one, on its way before the page asks for it. */
  let early: Job | undefined;
  /** Where the page reads its film at the moment. */
  let film = '';
  const openFilm = (id: number, url: string, agent = '') => {
    let address = '';
    try {
      // Its own reader may still hold the provider's only connection.
      stop(early);
      early = undefined;
      address = shell.film?.open(url, agent && `User-Agent: ${agent}`) ?? '';
    } catch {
      // The page then asks for blocks.
    }
    film = address || film;
    reply(id, 'ack', null);
    reply(id, 'head', {
      status: address ? 200 : 404,
      statusText: '',
      url,
      headers: {},
      binary: false,
      chunks: 1,
    });
    reply(id, 'data', address);
  };
  const closeFilm = (address: string) => {
    // A film that ends late does not end the next one.
    if (film && address === film) {
      film = '';
      shell.film?.close();
    }
  };
  const reply = (id: number, kind: string, value: unknown, index = 0) =>
    run(
      `window.__vegaReply&&window.__vegaReply(${id},"${kind}",${literal(
        value,
      )},${index});true;`,
    );

  const begin = (message: FetchMessage): Job => {
    const {url, method, headers, body, binary, part} = message;
    const request = new XMLHttpRequest() as Request;
    const job: Job = {
      request,
      key: keyOf(message),
      sent: Date.now(),
      answered: 0,
      loaded: 0,
      ended: () => {},
    };
    const end = (failure?: string) => {
      if (job.done) {
        return;
      }
      job.done = true;
      job.failure = failure;
      job.ended();
    };
    request.onerror = () => end('network');
    request.ontimeout = () => end('timeout');
    if (part) {
      request.onreadystatechange = () => {
        if (request.readyState === 2) {
          job.answered = Date.now();
        }
        if (request.readyState === 2 && request.status === 200) {
          end('no parts');
          request.abort();
        }
      };
    }
    request.onload = () => {
      job.loaded = Date.now();
      end();
    };
    try {
      request.open(method, url);
      request.timeout = TIMEOUT_MS;
      request.responseType = binary ? 'arraybuffer' : 'text';
      Object.keys(headers).forEach((name) =>
        request.setRequestHeader(name, headers[name]),
      );
      request.send(body);
    } catch {
      end('not sent');
    }
    return job;
  };
  const stop = (job?: Job) => {
    if (job && !job.done) {
      job.done = true;
      job.request.abort();
    }
  };
  /** Goes straight on in the film, where the last block ended. */
  const goOn = (message: FetchMessage, request: XMLHttpRequest) => {
    const range = /(\d+)-(\d+)\/(\d+)/.exec(
      parseHeaders(request.getAllResponseHeaders())['content-range'] ?? '',
    );
    const at = Number(range?.[2]) + 1;
    if (message.ahead && request.status === 206 && at < Number(range?.[3])) {
      const headers: Record<string, string> = {};
      Object.keys(message.headers).forEach((name) => {
        headers[name.toLowerCase()] = message.headers[name];
      });
      headers.range = `bytes=${at}-${at + message.ahead - 1}`;
      early = begin({...message, headers});
    }
  };

  const send = (message: FetchMessage) => {
    const {id, url, binary, part} = message;
    if (!/^https?:\/\//i.test(url)) {
      reply(id, 'error', null);
      return;
    }
    // The page stops waiting for this way when even this does not arrive.
    reply(id, 'ack', null);
    const wanted = Date.now();
    let job: Job | undefined;
    if (part) {
      if (early?.key === keyOf(message) && !early.failure) {
        job = early;
      } else {
        // One connection at a time for a film.
        stop(early);
      }
      early = undefined;
    }
    const mine = job ?? begin(message);
    open.set(id, mine);
    mine.ended = () => {
      if (!open.delete(id)) {
        return;
      }
      const {request, failure} = mine;
      if (failure) {
        reply(id, 'error', failure);
        return;
      }
      if (part) {
        goOn(message, request);
      }
      const data = binary ? base64Of(request) : request.responseText ?? '';
      // Base64 length is a multiple of four, and so is CHUNK.
      const chunks = Math.ceil(data.length / CHUNK);
      reply(id, 'head', {
        status: request.status,
        statusText: '',
        url: request.responseURL || url,
        headers: {
          ...parseHeaders(request.getAllResponseHeaders()),
          // For the diagnostics: server, transfer, and what the page waited for.
          ...(part
            ? {
                'x-vega-took': [
                  mine.answered - mine.sent,
                  mine.loaded - mine.answered,
                  Math.max(0, mine.loaded - wanted),
                ].join(),
              }
            : {}),
        },
        binary,
        chunks,
      });
      for (let i = 0; i < chunks; i++) {
        reply(id, 'data', data.slice(i * CHUNK, (i + 1) * CHUNK), i);
      }
    };
    if (mine.done) {
      mine.ended();
    }
  };

  return {
    receive(text: string) {
      let message: Message;
      try {
        message = JSON.parse(text);
      } catch {
        return;
      }
      if (message.type === 'fetch') {
        send(message);
      } else if (message.type === 'cancel') {
        const job = open.get(message.id);
        open.delete(message.id);
        stop(job);
      } else if (message.type === 'halt') {
        stop(early);
        early = undefined;
      } else if (message.type === 'film') {
        openFilm(message.id, message.url, message.agent);
      } else if (message.type === 'filmEnd') {
        closeFilm(message.address);
      } else if (message.type === 'exit') {
        shell.exit();
      } else if (message.type === 'play') {
        const {id, url, title, live} = message;
        const language = message.language === 'en' ? 'en' : 'fr';
        if (/^https?:\/\//i.test(url)) {
          const seekStep = seekSteps.find((step) => step === message.seekStep);
          const accent = /^#[\da-f]{3,8}$/i.test(message.accent ?? '')
            ? message.accent
            : undefined;
          shell.play({id, url, title, live, language, seekStep, accent});
        }
      } else if (message.type === 'player') {
        shell.command(message);
      } else if (
        message.type === 'gateway' ||
        message.type === 'gateway-answer'
      ) {
        shell.gateway(message);
      }
    },
    /** Tells the page what the native player does. */
    report(id: number, report: Report) {
      run(
        `window.__vegaPlayer&&window.__vegaPlayer(${id},${literal(
          report,
        )});true;`,
      );
    },
    close() {
      const jobs = [...open.values(), early];
      open.clear();
      early = undefined;
      jobs.forEach(stop);
      closeFilm(film);
    },
  };
}
