/**
 * The web gateway inside the app: a phone at home opens the page this TV
 * serves. The shell keeps strangers out and hands over the page; everything
 * said afterwards is sealed, and only the app's own page can read it.
 */
export interface Server {
  start(
    address: string,
    port: number,
    onRequest: (request: string) => void,
  ): string;
  reply(id: number, status: number, type: string, body: string): void;
  stop(): void;
  addresses(): string;
}
interface Asked {
  id: number;
  method: string;
  path: string;
  headers: Record<string, string>;
  body: string;
}
/** What the app's page tells the shell. */
export type GatewayMessage =
  | {type: 'gateway'; on: boolean}
  | {
      type: 'gateway-answer';
      id: number;
      status: number;
      /** A long answer comes in several parts. */
      part: string;
      last: boolean;
    };

export const PORTS = [4780, 4781, 4782, 4783, 4784];
const PATHS = ['/open/hello', '/open', '/api'];
const ADDRESS_MS = 5000;

/** JSON is valid JavaScript except for these two line separators. */
const literal = (value: unknown) =>
  JSON.stringify(value)
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

const own = (server: Server) => server.addresses().split(',').filter(Boolean);
/** The one of the home network, before those of a VPN. */
export const homeAddress = (addresses: string[]) =>
  addresses.find((address) => address.startsWith('192.168.')) ??
  addresses.find((address) => !address.startsWith('169.254.')) ??
  '';

/** Why a request is refused before anything reads it, or 0. */
export function refusal(
  {method, path, headers}: Asked,
  address: string,
  port: number,
): number {
  // A website that points its own name at this TV is not this TV's page.
  const host = headers.host ?? '';
  if (host !== `${address}:${port}`) {
    return 403;
  }
  if (method === 'GET') {
    return path === '/' ? 0 : 404;
  }
  if (method !== 'POST') {
    return 405;
  }
  // Every browser names the page a POST comes from.
  const site = headers['sec-fetch-site'];
  if (
    headers.origin !== `http://${host}` ||
    (site !== undefined && site !== 'same-origin') ||
    !/^application\/json\b/.test(headers['content-type'] ?? '')
  ) {
    return 403;
  }
  return PATHS.includes(path) ? 0 : 404;
}

export function createGateway(
  server: Server | null | undefined,
  run: (script: string) => void,
  page: string,
) {
  let port = 0;
  let address = '';
  /** The page wants it open, and the app is on the screen. */
  let wanted = false;
  let awake = true;
  let timer: ReturnType<typeof setInterval> | undefined;
  /** What the page was told last. */
  let told = '';
  const parts = new Map<number, string>();
  const tell = (event: object) =>
    run(`window.__tiviGateway&&window.__tiviGateway(${literal(event)});true;`);
  const say = (event: object) => {
    const now = JSON.stringify(event);
    if (now !== told) {
      told = now;
      tell(event);
    }
  };
  const json = (id: number, status: number, body: string) =>
    server?.reply(id, status, 'application/json; charset=utf-8', body);

  const receive = (text: string) => {
    const asked: Asked = JSON.parse(text);
    const refused = refusal(asked, address, port);
    if (refused) {
      json(asked.id, refused, '{"error":"Introuvable."}');
    } else if (asked.method === 'GET') {
      server?.reply(asked.id, 200, 'text/html; charset=utf-8', page);
    } else {
      // Without an answer the server says 503, and the page why.
      tell({event: 'ask', id: asked.id, path: asked.path, body: asked.body});
    }
  };
  const shut = () => {
    parts.clear();
    if (port) {
      port = 0;
      address = '';
      server?.stop();
    }
  };
  /** Opens on the address the TV has now; another one closes the last. */
  const follow = () => {
    if (!server) {
      say({event: 'failed'});
      return;
    }
    const now = homeAddress(own(server));
    if (port && now === address) {
      say({event: 'open', address: `${address}:${port}`});
      return;
    }
    shut();
    if (!now) {
      say({event: 'open', address: ''});
      return;
    }
    for (const one of PORTS) {
      if (!server.start(now, one, receive)) {
        port = one;
        address = now;
        say({event: 'open', address: `${address}:${port}`});
        return;
      }
    }
    // Asked again at the next look: another app may leave a port.
    say({event: 'failed'});
  };
  const update = () => {
    if (timer) {
      clearInterval(timer);
    }
    timer = undefined;
    if (wanted && awake) {
      follow();
      timer = setInterval(follow, ADDRESS_MS);
    } else {
      shut();
    }
  };

  return {
    receive(message: GatewayMessage) {
      if (message.type === 'gateway') {
        wanted = message.on;
        // The page may have been loaded again: it is told once more.
        told = '';
        update();
        return;
      }
      const {id, status, part, last} = message;
      const body = (parts.get(id) ?? '') + part;
      if (last) {
        parts.delete(id);
        json(id, status, body);
      } else {
        parts.set(id, body);
      }
    },
    /** Behind another app nobody sees the code: nothing answers either. */
    show(on: boolean) {
      if (on !== awake) {
        awake = on;
        told = '';
        update();
      }
    },
    close() {
      wanted = false;
      update();
    },
  };
}
