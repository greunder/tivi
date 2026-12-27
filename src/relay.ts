import {fromByteArray} from 'base64-js';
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
}

type Message =
  | FetchMessage
  | {type: 'cancel'; id: number}
  | {type: 'exit'}
  | ({type: 'play'} & PlayRequest)
  | ({type: 'player'} & PlayerCommand);

interface Shell {
  exit(): void;
  play(request: PlayRequest): void;
  command(command: PlayerCommand): void;
}

const CHUNK = 256 * 1024;
const TIMEOUT_MS = 180000;

/** JSON is valid JavaScript except for these two line separators. */
const literal = (value: unknown) =>
  JSON.stringify(value)
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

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

export function createRelay(run: (script: string) => void, shell: Shell) {
  const open = new Map<number, XMLHttpRequest>();
  const reply = (id: number, kind: string, value: unknown, index = 0) =>
    run(
      `window.__vegaReply&&window.__vegaReply(${id},"${kind}",${literal(
        value,
      )},${index});true;`,
    );

  const send = (message: FetchMessage) => {
    const {id, url, method, headers, body, binary} = message;
    if (!/^https?:\/\//i.test(url)) {
      reply(id, 'error', null);
      return;
    }
    // The page stops waiting for this way when even this does not arrive.
    reply(id, 'ack', null);
    const request = new XMLHttpRequest();
    open.set(id, request);
    const fail = (reason: string) => {
      if (open.delete(id)) {
        reply(id, 'error', reason);
      }
    };
    request.onerror = () => fail('network');
    request.ontimeout = () => fail('timeout');
    request.onload = () => {
      if (!open.delete(id)) {
        return;
      }
      const data: string = binary
        ? fromByteArray(new Uint8Array(request.response as ArrayBuffer))
        : request.responseText;
      // Base64 length is a multiple of four, and so is CHUNK.
      const chunks = Math.ceil(data.length / CHUNK);
      reply(id, 'head', {
        status: request.status,
        statusText: '',
        url: request.responseURL || url,
        headers: parseHeaders(request.getAllResponseHeaders()),
        binary,
        chunks,
      });
      for (let i = 0; i < chunks; i++) {
        reply(id, 'data', data.slice(i * CHUNK, (i + 1) * CHUNK), i);
      }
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
      fail('not sent');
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
        const request = open.get(message.id);
        open.delete(message.id);
        request?.abort();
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
      const requests = [...open.values()];
      open.clear();
      requests.forEach((request) => request.abort());
    },
  };
}
