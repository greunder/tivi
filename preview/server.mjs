// Aperçu de tivi sur un ordinateur : node tivi-apercu.mjs
import http from 'node:http';
import https from 'node:https';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';

/** path -> {type, data (base64)}; filled in by build.mjs. */
const FILES = {/* FILES */};

const PORT = Number(process.env.PORT) || 4710;
const HOST = '127.0.0.1';
const TRIAL_GATEWAY = Number(process.env.PASSERELLE_ESSAI) || 0;
// Only the page served here knows this, so no other website can use the relay.
const TOKEN = randomBytes(16).toString('hex');
const HOSTS = [`${HOST}:${PORT}`, `localhost:${PORT}`];

const TV = `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>tivi</title><script src="tv.js" data-token="${TOKEN}"></script></head><body><div id="app"></div></body></html>`;

const PASSED = [
  'content-type',
  'content-length',
  'content-range',
  'content-encoding',
  'accept-ranges',
];

function relay(request, response, address, hops = 0) {
  const fail = () => {
    if (response.headersSent) {
      response.destroy();
      return;
    }
    // Never prints the address: it holds the password.
    response.writeHead(502, {'x-net-error': '1'}).end();
  };
  let url;
  try {
    url = new URL(address);
  } catch {
    return fail();
  }
  if (!/^https?:$/.test(url.protocol) || hops > 5) {
    return fail();
  }
  // Trials never reach the home network: one address leads to their own gateway, the others to nothing.
  if (TRIAL_GATEWAY && !/^(127\.0\.0\.1|localhost)$/.test(url.hostname)) {
    if (url.host === '192.168.1.20:4780') {
      url = new URL(url.pathname + url.search, `http://127.0.0.1:${TRIAL_GATEWAY}`);
    } else if (/^(10|172|192\.168)\./.test(url.hostname)) {
      return fail();
    }
  }
  const headers = {'user-agent': request.headers['user-agent'] ?? 'Mozilla/5.0'};
  for (const name of ['accept', 'range', 'authorization', 'content-type', 'content-length']) {
    if (request.headers[name] && !(hops && name.startsWith('content'))) {
      headers[name] = request.headers[name];
    }
  }
  const upstream = (url.protocol === 'https:' ? https : http).request(
    url,
    {
      method: hops ? 'GET' : request.method,
      headers,
      agent: false,
      insecureHTTPParser: true,
    },
    reply => {
      const next = reply.headers.location;
      if ([301, 302, 303, 307, 308].includes(reply.statusCode) && next) {
        response.off('close', stop);
        reply.destroy();
        let target;
        try {
          target = new URL(next, url).href;
        } catch {
          return fail();
        }
        relay(request, response, target, hops + 1);
        return;
      }
      const sent = {
        'x-net-url': encodeURIComponent(url.href),
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      };
      for (const name of PASSED) {
        if (reply.headers[name]) {
          sent[name] = reply.headers[name];
        }
      }
      // A reply must never run as a page of this server.
      if (/html|svg|xml|script/i.test(sent['content-type'] ?? '')) {
        sent['content-type'] = 'text/plain; charset=utf-8';
      }
      response.writeHead(reply.statusCode, sent);
      reply.on('error', fail);
      reply.pipe(response);
    },
  );
  // Subscriptions often allow one connection: close it as soon as the page does.
  const stop = () => upstream.destroy();
  response.once('close', stop);
  upstream.setTimeout(30000, stop);
  upstream.on('error', fail);
  if (hops) {
    upstream.end();
  } else {
    request.pipe(upstream);
  }
}

const server = http.createServer((request, response) => {
  if (!HOSTS.includes(request.headers.host)) {
    response.writeHead(403).end();
    return;
  }
  const url = new URL(request.url, `http://${HOST}`);
  if (url.pathname === `/net/${TOKEN}`) {
    relay(request, response, url.searchParams.get('u'));
    return;
  }
  const name = url.pathname.slice(1) || 'index.html';
  if (name === 'tv.html') {
    response
      .writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'})
      .end(TV);
    return;
  }
  const file = Object.hasOwn(FILES, name) ? FILES[name] : undefined;
  if (!file) {
    response.writeHead(404).end();
    return;
  }
  response
    .writeHead(200, {'content-type': file.type, 'cache-control': 'no-store'})
    .end(Buffer.from(file.data, 'base64'));
});

const address = `http://${HOST}:${PORT}/`;
const show = () => {
  if (process.env.NO_OPEN) {
    return;
  }
  const [command, args] =
    process.platform === 'darwin'
      ? ['open', [address]]
      : process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '', address]]
        : ['xdg-open', [address]];
  spawn(command, args, {stdio: 'ignore', detached: true})
    .on('error', () => {})
    .unref();
};
server.on('error', error => {
  console.log(
    error.code === 'EADDRINUSE'
      ? `L'aperçu semble déjà ouvert : ${address}`
      : `L'aperçu n'a pas pu démarrer : ${error.message}`,
  );
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  console.log(`Aperçu tivi : ${address}\nPour l'arrêter : Ctrl + C`);
  show();
});
