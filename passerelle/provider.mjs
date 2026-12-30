/** Asks providers and TMDB on behalf of the page. */
import {AsyncLocalStorage} from 'node:async_hooks';
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import {BlockList, isIP} from 'node:net';
import {networkInterfaces} from 'node:os';
import {createGunzip, createInflate} from 'node:zlib';
import {createLists, told as explained} from './lists.mjs';

const AGENT = 'Mozilla/5.0 (Linux) AppleWebKit/537.36 Chrome/120 Safari/537.36';
const LIMIT = 200 * 1024 * 1024;

/**
 * True while it works for the phone of a TV apart, which nobody accepted: it
 * may not make this computer read its own services, nor those behind a VPN.
 */
export const limited = new AsyncLocalStorage();
const inside = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
]) {
  inside.addSubnet(net, bits);
}
const outside6 = new BlockList();
outside6.addSubnet('2000::', 3, 'ipv6');
export function reachable(address, interfaces = networkInterfaces()) {
  const ip = address.replace(/^::ffff:(?=\d+\.)/i, '');
  const all = Object.values(interfaces).flat();
  if (all.some((entry) => entry.address === ip)) {
    return false;
  }
  if (isIP(ip) === 6) {
    return outside6.check(ip, 'ipv6');
  }
  if (!inside.check(ip)) {
    return isIP(ip) === 4;
  }
  // A server at home, on the network of the phones and TVs themselves.
  return all.some((entry) => {
    if (entry.family !== 'IPv4' || entry.internal || !/^192\.168\./.test(entry.address)) {
      return false;
    }
    const near = new BlockList();
    near.addSubnet(entry.address, Number(entry.cidr?.split('/')[1] ?? 32));
    return near.check(ip);
  });
}
const lookup = (name, options, done) =>
  dns.lookup(name, {...options, all: true}, (error, found = []) => {
    const bad = error ?? (found.every(({address}) => reachable(address)) ? null : new Error('forbidden'));
    if (bad) {
      done(bad);
    } else if (options.all) {
      done(null, found);
    } else {
      done(null, found[0].address, found[0].family);
    }
  });

/** The text at an address; errors never carry it, as it holds the password. */
export function read(address, headers = {}, hops = 0) {
  return new Promise((resolve, reject) => {
    let url;
    try {
      url = new URL(address);
    } catch {
      reject(new Error('Adresse non valable.'));
      return;
    }
    if (!/^https?:$/.test(url.protocol) || hops > 5) {
      reject(new Error('Adresse non valable.'));
      return;
    }
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (limited.getStore() && isIP(host) && !reachable(host)) {
      reject(new Error('Cette adresse n’est pas autorisée.'));
      return;
    }
    const request = (url.protocol === 'https:' ? https : http).get(
      url,
      {
        headers: {
          'user-agent': AGENT,
          'accept-encoding': 'gzip, deflate',
          ...headers,
        },
        insecureHTTPParser: true,
        ...(limited.getStore() ? {lookup} : {}),
      },
      (reply) => {
        const {statusCode = 0} = reply;
        const {location} = reply.headers;
        if (statusCode >= 300 && statusCode < 400 && location) {
          reply.destroy();
          let next;
          try {
            next = new URL(location, url).href;
          } catch {
            reject(new Error('Adresse non valable.'));
            return;
          }
          read(next, {}, hops + 1).then(resolve, reject);
          return;
        }
        if (statusCode !== 200) {
          reply.destroy();
          const error = new Error(
            `Le serveur a répondu avec l'erreur ${statusCode}.`,
          );
          error.status = statusCode;
          reject(error);
          return;
        }
        const encoding = reply.headers['content-encoding'];
        const body =
          encoding === 'gzip'
            ? reply.pipe(createGunzip())
            : encoding === 'deflate'
            ? reply.pipe(createInflate())
            : reply;
        const parts = [];
        let size = 0;
        const failed = () => reject(new Error("La réponse s'est interrompue."));
        reply.on('error', failed);
        body.on('error', failed);
        body.on('data', (part) => {
          size += part.length;
          if (size > LIMIT) {
            reply.destroy();
            reject(new Error('La réponse est trop grande.'));
          } else {
            parts.push(part);
          }
        });
        body.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
      },
    );
    request.setTimeout(30000, () => request.destroy(new Error('late')));
    request.on('error', (error) =>
      reject(
        error.message === 'forbidden'
          ? new Error('Cette adresse n’est pas autorisée.')
          : Object.assign(
              new Error(
                error.message === 'late'
                  ? "Le serveur n'a pas répondu à temps."
                  : 'Le serveur est injoignable.',
              ),
              {why: error.message === 'late' ? 'late' : error.code || 'lost'},
            ),
      ),
    );
  });
}

/** Whether names are found at all: the one asked is where updates come from. */
const online = () =>
  new Promise((done) => {
    const timer = setTimeout(() => done(false), 4000);
    dns.lookup('github.com', (error) => {
      clearTimeout(timer);
      done(!error);
    });
  });

/** Requests of one space do not read what another one asked for. */
const [open, apart] = [createLists(read), createLists(read)];
const lists = () => (limited.getStore() ? apart : open);
export const categories = (...sent) => lists().categories(...sent);
export const channels = (...sent) => lists().channels(...sent);
export const titles = (...sent) => lists().titles(...sent);
export const check = (...sent) => lists().check(...sent);
export const checkTmdb = (...sent) => lists().checkTmdb(...sent);
export const readSubscription = (...sent) => lists().readSubscription(...sent);
export const told = (error, source, info, connected = online) =>
  explained(error, source, info, connected);
export {isHeading, parsePlaylist} from './lists.mjs';
