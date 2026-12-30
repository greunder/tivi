/**
 * What the page and the TV tell each other in secret. A browser keeps its own
 * encryption for https pages, and a Fire TV has no certificate: this does the
 * same in plain JavaScript. The other half is
 * libs/tv/data-access/src/companion-secret.ts in web/tivi.patch.
 */
import {gcm} from '@noble/ciphers/aes.js';
import {p256} from '@noble/curves/nist.js';
import {hkdf} from '@noble/hashes/hkdf.js';
import {sha256} from '@noble/hashes/sha2.js';

const utf8 = new TextEncoder();
const joined = (...parts) => {
  const all = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
};
export const toText = (bytes) => {
  let text = '';
  for (let at = 0; at < bytes.length; at += 8192) {
    text += String.fromCharCode(...bytes.subarray(at, at + 8192));
  }
  return btoa(text);
};
export const toBytes = (text) =>
  Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));

export function pageKeys() {
  const own = p256.utils.randomSecretKey();
  return {own, publicKey: toText(p256.getPublicKey(own, false))};
}

/** The key both sides compute; it never travels. */
export function agree({own, publicKey}, theirs) {
  const tv = toBytes(theirs);
  const shared = p256.getSharedSecret(own, tv, false).subarray(1, 33);
  const transcript = joined(tv, toBytes(publicKey));
  return toText(
    hkdf(sha256, shared, sha256(transcript), utf8.encode('tivi sync 2'), 32),
  );
}

export function seal(key, about, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = gcm(toBytes(key), iv, utf8.encode(about)).encrypt(
    utf8.encode(JSON.stringify(value)),
  );
  return {iv: toText(iv), data: toText(data)};
}
export const unseal = (key, about, {iv, data}) =>
  JSON.parse(
    new TextDecoder().decode(
      gcm(toBytes(key), toBytes(iv), utf8.encode(about)).decrypt(toBytes(data)),
    ),
  );
