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
