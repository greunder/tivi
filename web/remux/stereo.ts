import {AudioSample} from 'mediabunny';

const HALF = Math.SQRT1_2;
/** Where the centre and the surround pairs lie, in the order decoders give. */
const layouts: Record<
  number,
  {centre?: number; around: number[]; behind?: number}
> = {
  3: {centre: 2, around: []},
  4: {around: [2]},
  5: {centre: 2, around: [3]},
  6: {centre: 2, around: [4]},
  7: {centre: 2, around: [5], behind: 4},
  8: {centre: 2, around: [4, 6]},
};

/**
 * Brings the sound of a film down to two channels with its voices, and lowers
 * the loudest moments instead of cutting them off.
 */
export class Stereo {
  private gain = 1;

  mix(planes: Float32Array[]): Float32Array<ArrayBuffer> {
    const length = planes[0].length;
    const out = new Float32Array(length * 2);
    const layout = layouts[planes.length];
    let peak = 0;
    for (const side of [0, 1]) {
      const at = side * length;
      const front = planes[Math.min(side, planes.length - 1)];
      const centre =
        layout?.centre === undefined ? undefined : planes[layout.centre];
      const behind =
        layout?.behind === undefined ? undefined : planes[layout.behind];
      const around = (layout?.around ?? []).map(
        (first) => planes[first + side],
      );
      for (let i = 0; i < length; i++) {
        let value = front[i];
        if (centre) {
          value += HALF * centre[i];
        }
        if (behind) {
          value += 0.5 * behind[i];
        }
        for (const plane of around) {
          value += HALF * plane[i];
        }
        out[at + i] = value;
        peak = Math.max(peak, Math.abs(value));
      }
    }
    // Down at once, back up in about a second; a ramp keeps it unheard.
    const before = this.gain;
    const allowed = peak > 0.98 ? 0.98 / peak : 1;
    const after = Math.min(allowed, before + (1 - before) * 0.02 + 0.0005);
    this.gain = after;
    if (before < 1 || after < 1) {
      const ramp = Math.min(64, length);
      for (const side of [0, length]) {
        for (let i = 0; i < length; i++) {
          const share = Math.min(1, i / ramp);
          const value = out[side + i] * (before + (after - before) * share);
          out[side + i] = Math.max(-0.99, Math.min(0.99, value));
        }
      }
    }
    return out;
  }

  /** The sample in two channels; one that has them already is left alone. */
  of(sample: AudioSample): AudioSample {
    if (sample.numberOfChannels <= 2) {
      return sample;
    }
    const planes = Array.from(
      {length: sample.numberOfChannels},
      (_, planeIndex) => {
        const options = {planeIndex, format: 'f32-planar' as const};
        const plane = new Float32Array(sample.allocationSize(options) / 4);
        sample.copyTo(plane, options);
        return plane;
      },
    );
    const {timestamp, sampleRate} = sample;
    sample.close();
    return new AudioSample({
      data: this.mix(planes),
      format: 'f32-planar',
      numberOfChannels: 2,
      sampleRate,
      timestamp,
    });
  }
}
