/**
 * DTS-HD adds lossless or higher-rate data after an ordinary DTS frame. The
 * frame alone is a complete sound, and asks a TV for far less work.
 */
export function dtsCore(data: Uint8Array): Uint8Array {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data.length < 12 || view.getUint32(0) !== 0x7ffe8001) {
    return data;
  }
  const size = (((data[5] & 3) << 12) | (data[6] << 4) | (data[7] >> 4)) + 1;
  const next = (size + 3) & ~3;
  const more = next + 4 <= data.length && view.getUint32(next) === 0x64582025;
  return more ? data.subarray(0, size) : data;
}
