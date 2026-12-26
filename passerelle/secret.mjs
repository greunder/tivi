// Ce que la passerelle et la télé se disent en secret ; l'autre moitié est
// libs/tv/data-access/src/companion-secret.ts dans web/tivi.patch.
import {
  createCipheriv,
  createDecipheriv,
  createECDH,
  createHash,
  hkdfSync,
  randomBytes,
} from 'node:crypto';

const sha256 = (...parts) => {
  const hash = createHash('sha256');
  parts.forEach((part) => hash.update(part));
  return hash.digest();
};
const TAG = 16;

export const commitment = (publicKey) => sha256(publicKey).toString('base64');

export function pairingKeys() {
  const own = createECDH('prime256v1');
  return {own, publicKey: own.generateKeys()};
}

/** The key to keep, and the six digits both screens must show. */
export function agree(own, tvKey) {
  const transcript = Buffer.concat([tvKey, own.getPublicKey()]);
  // Throws when the TV's key is not a point of the curve.
  const shared = own.computeSecret(tvKey);
  const key = hkdfSync(
    'sha256',
    shared,
    sha256(transcript),
    Buffer.from('tivi sync 2'),
    32,
  );
  const number = sha256('tivi code 2', transcript).readUInt32BE(0) % 1_000_000;
  return {
    key: Buffer.from(key).toString('base64'),
    code: String(number).padStart(6, '0'),
  };
}

export function seal(key, about, value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'base64'), iv);
  cipher.setAAD(Buffer.from(about));
  const data = Buffer.concat([
    cipher.update(JSON.stringify(value), 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return {iv: iv.toString('base64'), data: data.toString('base64')};
}

/** Throws when the message was not sealed with this key, or was changed. */
export function unseal(key, about, {iv, data}) {
  const nonce = Buffer.from(String(iv), 'base64');
  const all = Buffer.from(String(data), 'base64');
  if (nonce.length !== 12 || all.length < TAG) {
    throw new Error('Message illisible.');
  }
  const cipher = createDecipheriv(
    'aes-256-gcm',
    Buffer.from(key, 'base64'),
    nonce,
    {authTagLength: TAG},
  );
  cipher.setAAD(Buffer.from(about));
  cipher.setAuthTag(all.subarray(-TAG));
  const text = Buffer.concat([
    cipher.update(all.subarray(0, -TAG)),
    cipher.final(),
  ]);
  return JSON.parse(text.toString('utf8'));
}
