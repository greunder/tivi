import {dtsCore} from './dts-core';
import {Stereo} from './stereo';

jest.mock('mediabunny', () => ({AudioSample: class {}}));

const silent = (channels: number) =>
  Array.from({length: channels}, () => new Float32Array(1000));

test.each([
  [3, 2],
  [5, 2],
  [6, 2],
  [7, 2],
  [8, 2],
])(
  'with %i channels the voices are heard on both sides',
  (channels, centre) => {
    const planes = silent(channels);
    planes[centre].fill(0.5);
    const out = new Stereo().mix(planes);
    expect(out[500]).toBeCloseTo(0.354, 2);
    expect(out[1500]).toBeCloseTo(0.354, 2);
  },
);

test('surround channels stay on their side and the low effects are left out', () => {
  const planes = silent(8);
  planes[3].fill(1);
  planes[4].fill(0.4);
  planes[7].fill(0.2);
  const out = new Stereo().mix(planes);
  expect(out[500]).toBeCloseTo(0.283, 2);
  expect(out[1500]).toBeCloseTo(0.141, 2);
});

test('the loudest moments are lowered, never cut, and quiet ones come back', () => {
  const stereo = new Stereo();
  const loud = silent(6).map((plane) => plane.fill(1));
  for (let i = 0; i < 3; i++) {
    stereo.mix(loud);
  }
  const out = stereo.mix(loud);
  expect(Math.max(...out)).toBeLessThanOrEqual(0.99);
  expect(out[500]).toBeCloseTo(0.98, 1);
  const quiet = silent(6);
  quiet[0].fill(0.1);
  let last = 0;
  for (let i = 0; i < 400; i++) {
    last = stereo.mix(quiet)[500];
  }
  expect(last).toBeCloseTo(0.1, 2);
});

test('of a DTS-HD packet only the ordinary DTS frame is kept', () => {
  const size = 1006;
  const packet = new Uint8Array(3000);
  const view = new DataView(packet.buffer);
  view.setUint32(0, 0x7ffe8001);
  packet[5] = ((size - 1) >> 12) & 3;
  packet[6] = ((size - 1) >> 4) & 255;
  packet[7] = ((size - 1) & 15) << 4;
  expect(dtsCore(packet)).toHaveLength(3000);
  view.setUint32(1008, 0x64582025);
  expect(dtsCore(packet)).toHaveLength(size);
  expect(dtsCore(new Uint8Array(20))).toHaveLength(20);
});
