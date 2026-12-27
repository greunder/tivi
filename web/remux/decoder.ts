/** How a separate decoder script joins the player's own Mediabunny. */
interface Packet {
  data: Uint8Array;
  clone(options: {data: Uint8Array}): Packet;
}
interface Decoder {
  prototype: {decode(packet: Packet): Promise<unknown>};
}
export interface SharedSound {
  registerDecoder(decoder: Decoder): void;
  /** Milliseconds spent waiting for these decoders, without the network. */
  decoding: number;
}

/** Follows the decoder's work, and may shorten what it is given. */
export function followDecoder(
  sound: SharedSound,
  shorten: (data: Uint8Array) => Uint8Array = (data) => data,
) {
  const register = sound.registerDecoder;
  sound.registerDecoder = (decoder) => {
    sound.registerDecoder = register;
    const {decode} = decoder.prototype;
    decoder.prototype.decode = async function (packet) {
      const data = shorten(packet.data);
      const begun = performance.now();
      try {
        return await decode.call(
          this,
          data === packet.data ? packet : packet.clone({data}),
        );
      } finally {
        sound.decoding += performance.now() - begun;
      }
    };
    register(decoder);
  };
}
export const sharedSound = () =>
  (window as unknown as {tiviSound: SharedSound}).tiviSound;
