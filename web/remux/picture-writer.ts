/**
 * Writes video packets as fragments of about a second. General muxers cut only
 * at key frames, which in a 4K film can be ten seconds and 25 MB apart: more
 * than a TV can hold before showing anything.
 */
export interface Packet {
  data: Uint8Array;
  /** Presentation time in seconds; packets arrive in decoding order. */
  timestamp: number;
  key: boolean;
}
interface Sample extends Packet {
  decode: number;
}

/** No codec here reorders pictures further than this. */
const REORDER = 16;
const FRAGMENT_SECONDS = 1;
const FRAGMENT_BYTES = 2 * 1024 * 1024;

const u32 = (...values: number[]) => {
  const bytes = new Uint8Array(values.length * 4);
  const view = new DataView(bytes.buffer);
  values.forEach((value, i) =>
    value < 0 ? view.setInt32(i * 4, value) : view.setUint32(i * 4, value),
  );
  return bytes;
};
const box = (type: string, ...parts: Uint8Array[]) => {
  const size = parts.reduce((sum, part) => sum + part.length, 8);
  const bytes = new Uint8Array(size);
  new DataView(bytes.buffer).setUint32(0, size);
  for (let i = 0; i < 4; i++) {
    bytes[4 + i] = type.charCodeAt(i);
  }
  let at = 8;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
};

/** The time scale of the only track in an initialisation segment. */
export function timescaleOf(init: Uint8Array) {
  for (let i = 0; i + 28 < init.length; i++) {
    // "mdhd"
    if (
      init[i] === 0x6d &&
      init[i + 1] === 0x64 &&
      init[i + 2] === 0x68 &&
      init[i + 3] === 0x64
    ) {
      const view = new DataView(init.buffer, init.byteOffset);
      return view.getUint32(i + (init[i + 4] === 1 ? 24 : 16));
    }
  }
  throw new Error('No time scale in the film header');
}

export class PictureWriter {
  /** Packets since the last key frame whose decoding time is still open. */
  private group: Packet[] = [];
  private times: number[] = [];
  private ready: Sample[] = [];
  private sequence = 0;
  private last = -1;

  constructor(private scale: number) {}

  /** Takes a packet; returns the fragments that became complete. */
  add(packet: Packet) {
    if (packet.key) {
      this.settle(0);
    }
    this.group.push(packet);
    // Kept sorted: decoding times are the presentation times in order.
    let at = this.times.length;
    while (at > 0 && this.times[at - 1] > packet.timestamp) {
      at--;
    }
    this.times.splice(at, 0, packet.timestamp);
    this.settle(REORDER);
    return this.cut(false);
  }
  end() {
    this.settle(0);
    return this.cut(true);
  }

  private settle(keep: number) {
    while (this.group.length > keep) {
      const packet = this.group.shift()!;
      const decode = Math.max(
        this.last + 1,
        Math.round(this.times.shift()! * this.scale),
      );
      this.last = decode;
      this.ready.push({...packet, decode});
    }
  }
  private cut(all: boolean) {
    const fragments: Uint8Array<ArrayBuffer>[] = [];
    let from = 0;
    let bytes = 0;
    // The last sample waits: its length is the distance to the next one.
    for (let i = 0; i < this.ready.length - 1; i++) {
      bytes += this.ready[i].data.length;
      const seconds =
        (this.ready[i + 1].decode - this.ready[from].decode) / this.scale;
      if (seconds >= FRAGMENT_SECONDS || bytes >= FRAGMENT_BYTES) {
        fragments.push(
          this.fragment(
            this.ready.slice(from, i + 1),
            this.ready[i + 1].decode,
          ),
        );
        from = i + 1;
        bytes = 0;
      }
    }
    const rest = this.ready.slice(from);
    if (all && rest.length) {
      const end = rest[rest.length - 1].decode;
      const step =
        rest.length > 1
          ? (end - rest[0].decode) / (rest.length - 1)
          : this.scale / 25;
      fragments.push(this.fragment(rest, end + Math.round(step)));
      this.ready = [];
    } else {
      this.ready = rest;
    }
    return fragments;
  }
  private fragment(samples: Sample[], end: number) {
    const rows = samples.flatMap((sample, i) => [
      (samples[i + 1]?.decode ?? end) - sample.decode,
      sample.data.length,
      sample.key ? 0x02000000 : 0x01010000,
      Math.round(sample.timestamp * this.scale) - sample.decode,
    ]);
    const start = samples[0].decode;
    const moof = (offset: number) =>
      box(
        'moof',
        box('mfhd', u32(0, this.sequence)),
        box(
          'traf',
          box('tfhd', u32(0x020000, 1)),
          box(
            'tfdt',
            u32(0x01000000, Math.floor(start / 2 ** 32), start % 2 ** 32),
          ),
          box('trun', u32(0x01000f01, samples.length, offset, ...rows)),
        ),
      );
    this.sequence++;
    const head = moof(moof(0).length + 8);
    const size = samples.reduce((sum, {data}) => sum + data.length, 8);
    const bytes = new Uint8Array(head.length + size);
    bytes.set(head);
    bytes.set(u32(size, 0x6d646174), head.length);
    let at = head.length + 8;
    for (const {data} of samples) {
      bytes.set(data, at);
      at += data.length;
    }
    return bytes;
  }
}
