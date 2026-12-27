/** What the separate decoder scripts take from the player's own Mediabunny. */
const shared = (window as unknown as {tiviSound: typeof import('mediabunny')})
  .tiviSound;
export const {
  AudioSample,
  CustomAudioDecoder,
  CustomAudioEncoder,
  EncodedPacket,
  Logging,
  registerEncoder,
} = shared;
// Looked up when called: see followDecoder.
export const registerDecoder: typeof shared.registerDecoder = (decoder) =>
  shared.registerDecoder(decoder);
