/**
 * Plays a film file through Media Source Extensions. The picture is copied as
 * it is; sound the web view cannot decode (Dolby AC-3 and E-AC-3) is decoded
 * here and encoded again as Opus. The file is read once, by ranges.
 *
 * A packaged page cannot import modules, so this is a classic script that is
 * loaded for the first film and leaves `window.tiviRemux`.
 */
import {
  ALL_FORMATS,
  AudioSample,
  AudioSampleSink,
  AudioSampleSource,
  CustomAudioDecoder,
  CustomAudioEncoder,
  CustomSource,
  EncodedPacket,
  EncodedAudioPacketSource,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Input,
  Logging,
  Mp4OutputFormat,
  NullTarget,
  Output,
  StreamTarget,
  registerDecoder,
  registerEncoder,
  type InputAudioTrack,
  type InputVideoTrack,
} from 'mediabunny';
import {registerAc3Decoder} from '@mediabunny/ac3';
import {FileReader, SourceError} from './file-reader';
import {PictureWriter, timescaleOf} from './picture-writer';
import {Stereo} from './stereo';
import {Tally} from './tally';
import {
  chooseSubtitle,
  SubtitleScanner,
  type Cue,
  type SubtitleChoice,
} from './subtitles';

registerAc3Decoder();

/**
 * Decoders in scripts of their own, as few films need them and they are large.
 * The lower the number, the less work the sound is for a TV.
 */
const SEPARATE: Record<string, {script: string; weight: number}> = {
  dts: {script: './sound-dts.js', weight: 1},
  truehd: {script: './sound-truehd.js', weight: 2},
};
/** The separate decoders join this copy of Mediabunny, not one of their own. */
const sound = {
  AudioSample,
  CustomAudioDecoder,
  CustomAudioEncoder,
  EncodedPacket,
  Logging,
  registerDecoder,
  registerEncoder,
  decoding: 0,
};
const decoders = new Map<string, Promise<void>>();
/** Resolves once this sound can be decoded. */
const decoderFor = (codec: string) => {
  const separate = SEPARATE[codec];
  if (!separate) {
    return Promise.resolve();
  }
  let ready = decoders.get(codec);
  if (!ready) {
    ready = new Promise<void>((done, failed) => {
      const script = document.createElement('script');
      script.src = separate.script;
      script.onload = () => done();
      script.onerror = () => failed(new Error(`No decoder for ${codec}`));
      document.head.appendChild(script);
    });
    decoders.set(codec, ready);
    ready.catch(() => decoders.delete(codec));
  }
  return ready;
};
/** A decoder this close to real time leaves nothing for the rest. */
const TOO_SLOW = 1.1;

export interface AudioChoice {
  id: number;
  /** ISO 639-2 code, "und" when the file does not say. */
  language: string;
  name: string;
  codec: string;
  channels: number;
}
export interface VideoChoice {
  id: number;
  codec: string;
  width: number;
  height: number;
}
export interface RemuxOptions {
  /** Languages in order of preference, as ISO 639-2 codes. */
  languages: string[];
  /** Language of the subtitles, "off", or null when never chosen. */
  subtitles?: string | null;
  /** Seconds; reading begins there instead of at the start. */
  start: number;
  /**
   * `unread` are the tracks no decoder here can play; `wanted` is one of them
   * when it would have been chosen, had it been readable.
   */
  onTracks(
    tracks: AudioChoice[],
    active: number,
    unread: AudioChoice[],
    wanted?: AudioChoice,
  ): void;
  onPictures(tracks: VideoChoice[], active: number): void;
  /** `unreadable` counts tracks made of pictures, which are not shown. */
  onSubtitles?(
    tracks: SubtitleChoice[],
    active: number,
    unreadable: number,
  ): void;
  onLog(text: string): void;
  /** `picture` names a format that was recognised, and that cannot be shown. */
  onFail(reason: string, cause: 'format' | 'source', picture?: string): void;
}
export interface RemuxHandle {
  source: string;
  setAudio(id: number): void;
  setPicture(id: number): void;
  /** The subtitles of a track at a moment of the film. */
  subtitles(id: number, time: number): Cue[];
  destroy(): void;
}

/** Seconds kept ready after and before the current position. */
const AHEAD = 25;
const BEHIND = 8;
/** A 4K film fills a TV's memory long before AHEAD: then this much is enough. */
const AHEAD_BYTES = 24 * 1024 * 1024;
const ENOUGH = 5;
const CACHE_BYTES = 8 * 1024 * 1024;
/** Picture and sound lie side by side in the file: keep both readers close. */
const APART = 1;
/** Codecs an MP4 may carry and the web view plays: copied without a change. */
const COPIED = new Set(['aac', 'opus', 'flac']);

const sleep = (ms: number) =>
  new Promise<void>((done) => setTimeout(() => done(), ms));

/** Appends and removes one at a time, as a SourceBuffer demands. */
class Lane {
  /** Key frames received since the last beginning; only for the picture. */
  private keys: number[] = [];
  private work: Promise<unknown> = Promise.resolve();
  constructor(readonly buffer: SourceBuffer, private video: HTMLVideoElement) {}

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.work.then(task, task);
    this.work = next.catch(() => undefined);
    return next;
  }
  private settle(action: () => void) {
    return new Promise<void>((resolve, reject) => {
      const {buffer} = this;
      const done = () => {
        buffer.removeEventListener('updateend', done);
        buffer.removeEventListener('error', failed);
        resolve();
      };
      const failed = () => {
        buffer.removeEventListener('updateend', done);
        buffer.removeEventListener('error', failed);
        reject(new Error('The web view refused the media data'));
      };
      buffer.addEventListener('updateend', done);
      buffer.addEventListener('error', failed);
      try {
        action();
      } catch (error) {
        buffer.removeEventListener('updateend', done);
        buffer.removeEventListener('error', failed);
        reject(error);
      }
    });
  }
  key(timestamp: number) {
    this.keys.push(timestamp);
  }
  /**
   * Removing part of a picture group removes all of it, even the part still to
   * be shown, so the picture is only ever cut at a key frame.
   */
  private cut(limit: number) {
    if (!this.keys.length) {
      return limit;
    }
    let end = 0;
    for (const key of this.keys) {
      if (key <= limit) {
        end = Math.max(end, key);
      }
    }
    this.keys = this.keys.filter((key) => key >= end);
    return end - 0.001;
  }
  append(data: Uint8Array<ArrayBuffer>, live: () => boolean) {
    return this.enqueue(async () => {
      while (live()) {
        try {
          return await this.settle(() => this.buffer.appendBuffer(data));
        } catch (error) {
          if ((error as Error).name !== 'QuotaExceededError') {
            throw error;
          }
          // Memory is full: drop what was watched, then wait for more.
          const end = this.cut(this.video.currentTime - 2);
          if (end > 0) {
            await this.settle(() => this.buffer.remove(0, end));
          }
          await sleep(500);
        }
      }
    });
  }
  trim() {
    const {buffered} = this.buffer;
    const end = this.cut(this.video.currentTime - BEHIND);
    if (buffered.length && buffered.start(0) < end - 5) {
      void this.enqueue(() => this.settle(() => this.buffer.remove(0, end)));
    }
  }
  /** Empties the buffer and makes it ready for a new beginning. */
  reset() {
    return this.enqueue(async () => {
      this.keys = [];
      this.buffer.abort();
      await this.settle(() => this.buffer.remove(0, Infinity));
    });
  }
  holds(time: number) {
    const {buffered} = this.buffer;
    for (let i = 0; i < buffered.length; i++) {
      if (buffered.start(i) <= time + 0.3 && buffered.end(i) > time + 0.3) {
        return true;
      }
    }
    return false;
  }
}

class PictureError extends Error {
  constructor(readonly codec: string) {
    super(`Picture format ${codec} is not supported`);
  }
}

const describe = (track: InputAudioTrack): AudioChoice => ({
  id: track.id,
  language: track.languageCode || 'und',
  name: track.name ?? '',
  codec: track.codec ?? String(track.internalCodecId ?? '?'),
  channels: track.numberOfChannels,
});

/** Picks a language the viewer prefers, never a commentary unless it is alone. */
export function chooseAudio<
  T extends {
    languageCode: string;
    name: string | null;
    disposition: {default: boolean; commentary: boolean};
  },
>(tracks: T[], languages: string[]): T | undefined {
  const main = tracks.filter(
    (track) =>
      !track.disposition.commentary &&
      !/comment|audio.?desc|\bAD\b/i.test(track.name ?? ''),
  );
  const pool = main.length ? main : tracks;
  for (const language of languages) {
    const match = pool.find((track) => track.languageCode === language);
    if (match) {
      return match;
    }
  }
  return pool.find((track) => track.disposition.default) ?? pool[0];
}

/** The same dubbing in a sound that is lighter to decode, when there is one. */
export function lightest<
  T extends {codec: string | null; languageCode: string; name: string | null},
>(track: T, tracks: T[]): T {
  const weight = ({codec}: T) => SEPARATE[codec ?? '']?.weight ?? 0;
  const kind = ({name}: T) =>
    /\b(VFF|VFQ|VFI|VF2|VOSTFR|VO|VF)\b/i.exec(name ?? '')?.[1].toUpperCase() ??
    '';
  return tracks
    .filter(
      (other) =>
        other.languageCode === track.languageCode &&
        kind(other) === kind(track) &&
        !/comment|audio.?desc|\bAD\b/i.test(other.name ?? ''),
    )
    .reduce(
      (best, other) => (weight(other) < weight(best) ? other : best),
      track,
    );
}

function open(
  video: HTMLVideoElement,
  url: string,
  options: RemuxOptions,
): RemuxHandle {
  const media = new MediaSource();
  const source = URL.createObjectURL(media);
  const file = new FileReader(url);
  const scanner = new SubtitleScanner(() => undefined);
  file.watch = (offset, data) => scanner.feed(offset, data);
  const input = new Input({
    formats: ALL_FORMATS,
    source: new CustomSource({
      getSize: () => file.getSize(),
      read: (start, end) => file.read(start, end),
      dispose: () => file.dispose(),
      maxCacheSize: CACHE_BYTES,
      prefetchProfile: 'fileSystem',
      handleUnhandledError: () => undefined,
    }),
  });
  let closed = false;
  let videoLane: Lane | undefined;
  let audioLane: Lane | undefined;
  let videoTrack: InputVideoTrack | undefined;
  let audioTrack: InputAudioTrack | undefined;
  let playable: InputAudioTrack[] = [];
  let unread: InputAudioTrack[] = [];
  /** The best sound of the film, when nothing here can decode it. */
  let wanted: InputAudioTrack | undefined;
  let best: InputAudioTrack | undefined;
  let pictures: {track: InputVideoTrack; type: string}[] = [];
  let videoRun = 0;
  let audioRun = 0;
  let runStart = 0;
  /** Where the sound of this run begins, when that is not where it was asked. */
  let soundFrom = 0;
  /** How far each reader has come, in seconds. */
  const reached = {video: 0, audio: 0};
  let videoDone = false;
  let audioDone = false;

  /** What the start of the film was spent on, for the log. */
  const steps: string[] = [];
  let stepAt = performance.now();
  const step = (name: string) => {
    const now = performance.now();
    steps.push(`${name} ${((now - stepAt) / 1000).toFixed(1)} s`);
    stepAt = now;
  };
  const shownAt = () => {
    step('picture');
    options.onLog(
      `Start: ${steps.join(', ')}; ${file.opened} connections, ${(
        file.received / 1048576
      ).toFixed(1)} MB${file.relayed}`,
    );
    video.addEventListener('waiting', waited);
  };
  const tally = new Tally(video, () => file);
  /** Once it has played for a while, then now and then, and at its end. */
  const telling = [30, 120, 600, 1800].map((after) =>
    setTimeout(() => options.onLog(tally.line), after * 1000),
  );
  let waits = 0;
  /** The picture stopped for want of data: at what speed does the film come? */
  const waited = () => {
    if (!video.seeking && ++waits <= 10) {
      options.onLog(
        `Waiting for the film at ${Math.round(video.currentTime)} s: ${(
          file.received / 1048576
        ).toFixed(0)} MB received${file.relayed}`,
      );
    }
  };
  video.addEventListener('playing', shownAt, {once: true});

  const fail = (error: unknown) => {
    if (closed) {
      return;
    }
    const reason = error instanceof Error ? error.message : String(error);
    destroy();
    options.onFail(
      reason,
      error instanceof SourceError ? 'source' : 'format',
      error instanceof PictureError ? error.codec : undefined,
    );
  };
  const finish = () => {
    if (videoDone && audioDone && media.readyState === 'open') {
      const wait = async () => {
        while (videoLane?.buffer.updating || audioLane?.buffer.updating) {
          await sleep(50);
        }
        if (videoDone && audioDone && media.readyState === 'open') {
          media.endOfStream();
        }
      };
      void wait().catch(() => undefined);
    }
  };
  /** Holds a reader back once enough is ready after the current position. */
  const pace = async (
    lane: 'video' | 'audio',
    timestamp: number,
    live: () => boolean,
  ) => {
    reached[lane] = Math.max(reached[lane], timestamp);
    const other = lane === 'video' ? 'audio' : 'video';
    while (live() && timestamp > reached[other] + APART) {
      await sleep(20);
    }
    while (live() && timestamp > video.currentTime + AHEAD) {
      await sleep(250);
    }
  };
  const muxer = (lane: Lane, live: () => boolean) =>
    new Output({
      format: new Mp4OutputFormat({
        fastStart: 'fragmented',
        minimumFragmentDuration: 0.5,
      }),
      target: new StreamTarget(
        new WritableStream({
          write: (chunk) =>
            live()
              ? lane.append(chunk.data as Uint8Array<ArrayBuffer>, live)
              : undefined,
        }),
      ),
    });

  /** The start of an MP4 for this picture track: codec, size, time scale. */
  const pictureHeader = async (
    track: InputVideoTrack,
    first: EncodedPacket,
  ) => {
    const parts: Uint8Array[] = [];
    const keep = (data: Uint8Array) => void parts.push(data.slice());
    const output = new Output({
      format: new Mp4OutputFormat({
        fastStart: 'fragmented',
        onFtyp: keep,
        onMoov: keep,
      }),
      target: new NullTarget(),
    });
    const packets = new EncodedVideoPacketSource(track.codec!);
    output.addVideoTrack(packets);
    await output.start();
    await packets.add(first, {
      decoderConfig: (await track.getDecoderConfig()) ?? undefined,
    });
    await output.finalize();
    return new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer());
  };

  const runVideo = async (from: number) => {
    const track = videoTrack!;
    const lane = videoLane!;
    const run = ++videoRun;
    const live = () => !closed && run === videoRun;
    runStart = from;
    videoDone = false;
    const sink = new EncodedPacketSink(track);
    const first =
      (await sink.getKeyPacket(from)) ?? (await sink.getFirstKeyPacket());
    if (!live()) {
      return;
    }
    if (!first) {
      reached.video = Infinity;
      return;
    }
    if (steps.length < 4) {
      step('place');
    }
    // Right on a key frame, its sound would be sought in the part before.
    if (from > 0 && Math.abs(first.timestamp - from) < 0.15) {
      const later = first.timestamp + 0.2;
      if (Math.abs(video.currentTime - from) < 0.05) {
        runStart = later;
        video.currentTime = later;
      }
      soundFrom = later;
    }
    const header = await pictureHeader(track, first);
    const writer = new PictureWriter(timescaleOf(header));
    await lane.append(header, live);
    let waiting: {timestamp: number; size: number}[] = [];
    let bytes = 0;
    for await (const packet of sink.packets(first)) {
      if (!live()) {
        break;
      }
      waiting.push({timestamp: packet.timestamp, size: packet.byteLength});
      bytes += packet.byteLength;
      while (live() && bytes > AHEAD_BYTES) {
        waiting = waiting.filter(({timestamp, size}) => {
          const ahead = timestamp > video.currentTime;
          bytes -= ahead ? 0 : size;
          return ahead;
        });
        if (
          bytes <= AHEAD_BYTES ||
          packet.timestamp < video.currentTime + ENOUGH
        ) {
          break;
        }
        await sleep(250);
      }
      if (packet.type === 'key') {
        lane.key(packet.timestamp);
      }
      for (const fragment of writer.add({
        data: packet.data,
        timestamp: packet.timestamp,
        key: packet.type === 'key',
      })) {
        await lane.append(fragment, live);
      }
      await pace('video', packet.timestamp, live);
    }
    if (live()) {
      for (const fragment of writer.end()) {
        await lane.append(fragment, live);
      }
      videoDone = true;
      reached.video = Infinity;
      finish();
    }
  };

  const runAudio = async (from: number) => {
    const track = audioTrack;
    const lane = audioLane;
    const run = ++audioRun;
    const live = () => !closed && run === audioRun;
    if (!track || !lane) {
      audioDone = true;
      reached.audio = Infinity;
      return;
    }
    audioDone = false;
    reached.audio = from;
    // The picture begins at a key frame, often seconds before: the sound joins
    // it there, as jumping between both places would read everything again.
    while (live() && reached.video < from - 0.1) {
      await sleep(20);
    }
    if (!live()) {
      return;
    }
    from = Math.max(from, soundFrom - from < 0.5 ? soundFrom : 0);
    const output = muxer(lane, live);
    if (COPIED.has(track.codec!)) {
      const sink = new EncodedPacketSink(track);
      const first =
        (await sink.getPacket(from)) ?? (await sink.getFirstPacket());
      const packets = new EncodedAudioPacketSource(track.codec!);
      output.addAudioTrack(packets);
      await output.start();
      const decoderConfig = (await track.getDecoderConfig()) ?? undefined;
      let begun = false;
      for await (const packet of sink.packets(first ?? undefined)) {
        if (!live()) {
          break;
        }
        await packets.add(packet, begun ? undefined : {decoderConfig});
        begun = true;
        await pace('audio', packet.timestamp, live);
      }
    } else {
      const samples = new AudioSampleSource({
        codec: 'opus',
        bitrate: 192000,
        transform: {numberOfChannels: 2, sampleRate: 48000},
      });
      output.addAudioTrack(samples);
      await output.start();
      const stereo = new Stereo();
      let first = NaN;
      let told = false;
      let decoded = sound.decoding;
      // Not from the very start, when the decoder is still being prepared.
      let since: {at: number; decoding: number} | undefined;
      try {
        for await (const sample of new AudioSampleSink(track).samples(
          Math.max(0, from),
        )) {
          const {timestamp} = sample;
          if (!live()) {
            sample.close();
            break;
          }
          const mixing = performance.now();
          const mixed = stereo.of(sample);
          const mixedIn = performance.now() - mixing;
          tally.sound.name = track.codec!;
          // Dolby Digital has no meter of its own: its mixing alone is known.
          tally.sound.work += mixedIn + sound.decoding - decoded;
          decoded = sound.decoding;
          tally.sound.seconds += mixed.duration;
          await samples.add(mixed);
          mixed.close();
          first = Number.isNaN(first) ? timestamp : first;
          if (!since && timestamp >= first + 5) {
            since = {at: timestamp, decoding: sound.decoding};
          }
          const played = since ? timestamp - since.at : 0;
          if (!told && track.codec! in SEPARATE && played >= 12) {
            told = true;
            const speed =
              (played * 1000) / Math.max(1, sound.decoding - since!.decoding);
            options.onLog(
              `Sound: ${track.codec} decoded at ${speed.toFixed(1)}x`,
            );
            if (speed < TOO_SLOW) {
              await output.cancel();
              return giveUp(track, 'too slow for this TV');
            }
          }
          await pace('audio', timestamp, live);
        }
      } catch (error) {
        // Only a decoder of our own is replaced; a lost server is not its fault.
        if (
          !live() ||
          error instanceof SourceError ||
          !(track.codec! in SEPARATE)
        ) {
          throw error;
        }
        await output.cancel();
        return giveUp(track, (error as Error).message);
      }
    }
    if (live()) {
      await output.finalize();
      audioDone = true;
      reached.audio = Infinity;
      finish();
    } else {
      await output.cancel();
    }
  };

  const restart = async (from: number, both: boolean) => {
    audioRun++;
    if (both) {
      videoRun++;
    }
    const mine = [videoRun, audioRun];
    await Promise.all([
      both ? videoLane?.reset() : undefined,
      audioLane?.reset(),
    ]);
    // A newer seek or language choice took over meanwhile.
    if (closed || mine[0] !== videoRun || mine[1] !== audioRun) {
      return;
    }
    if (both) {
      reached.video = -Infinity;
      runVideo(from).catch((error) => {
        fail(error);
      });
    }
    runAudio(from).catch(fail);
  };
  let seekTimer: ReturnType<typeof setTimeout> | undefined;
  const seeking = () => {
    const ready = () =>
      videoLane?.holds(video.currentTime) &&
      (!audioLane || audioLane.holds(video.currentTime));
    clearTimeout(seekTimer);
    // The first data for this very position is still on its way.
    const coming =
      videoLane?.buffer.buffered.length === 0 &&
      Math.abs(video.currentTime - runStart) < 1;
    if (!videoLane || coming || ready()) {
      return;
    }
    // Several quick jumps on the remote become one request.
    seekTimer = setTimeout(() => {
      if (!closed && !ready()) {
        restart(video.currentTime, true).catch(fail);
      }
    }, 250);
  };
  const trim = setInterval(() => {
    videoLane?.trim();
    audioLane?.trim();
  }, 5000);

  /** The sound to play, once its decoder is there. */
  const chooseSound = async () => {
    for (;;) {
      // The same language in another format first; without any, the picture alone.
      const chosen = chooseAudio(playable, [
        ...(best?.languageCode && best.languageCode !== 'und'
          ? [best.languageCode]
          : []),
        ...options.languages,
      ]);
      const track = chosen && lightest(chosen, playable);
      audioTrack = track;
      wanted = best && unread.includes(best) ? best : undefined;
      if (!track) {
        return;
      }
      try {
        return await decoderFor(track.codec!);
      } catch (error) {
        options.onLog(`Sound: ${(error as Error).message}`);
        dismiss(track);
      }
    }
  };
  const dismiss = (track: InputAudioTrack) => {
    playable = playable.filter((other) => other !== track);
    unread.push(track);
  };
  /** This TV cannot follow that sound: another one, or the picture alone. */
  const giveUp = async (track: InputAudioTrack, reason: string) => {
    if (closed || track !== audioTrack || !audioLane) {
      return;
    }
    options.onLog(`Sound: ${track.codec} given up, ${reason}`);
    audioRun++;
    best = track;
    dismiss(track);
    await chooseSound();
    const lane = audioLane;
    await lane.reset();
    if (closed) {
      return;
    }
    showSounds();
    if (audioTrack) {
      lane.buffer.changeType(await audioType());
      return restart(video.currentTime, false);
    }
    media.removeSourceBuffer(lane.buffer);
    audioLane = undefined;
    audioDone = true;
    reached.audio = Infinity;
    finish();
  };

  const begin = async () => {
    const picture = await input.getPrimaryVideoTrack();
    const sounds = await input.getAudioTracks();
    if (closed) {
      return;
    }
    step('header');
    if (!picture) {
      throw new Error('No picture');
    }
    if (!picture.codec) {
      throw new PictureError(String(picture.internalCodecId ?? ''));
    }
    for (const track of await input.getVideoTracks()) {
      const code = track.codec && (await track.getCodecParameterString());
      const kind = `video/mp4; codecs="${code}"`;
      if (code && MediaSource.isTypeSupported(kind)) {
        pictures.push({track, type: kind});
      }
    }
    const shown =
      pictures.find(({track}) => track.id === picture.id) ?? pictures[0];
    if (!shown) {
      throw new PictureError(picture.codec);
    }
    for (const track of sounds) {
      if (track.codec === 'dts') {
        // Mediabunny would go back to the start of the file to name the variant of
        // DTS, which the decoder does not ask for.
        const {_backing: known} = track as unknown as {
          _backing?: {internalTrack?: {info?: {dtsFormat?: string | null}}};
        };
        if (known?.internalTrack?.info) {
          known.internalTrack.info.dtsFormat ??= 'dtsc';
        }
      }
      if (
        track.codec &&
        (COPIED.has(track.codec) ||
          track.codec in SEPARATE ||
          (await track.canDecode()))
      ) {
        playable.push(track);
      } else {
        unread.push(track);
      }
    }
    options.onLog(
      `Film: ${picture.codec}, sound ${
        sounds
          .map((t) => `${t.languageCode} ${describe(t).codec}`)
          .join(', ') || 'none'
      }`,
    );
    const duration =
      (await input.getDurationFromMetadata()) ??
      (await input.computeDuration());
    if (closed) {
      return;
    }
    videoTrack = shown.track;
    best = chooseAudio(sounds, options.languages);
    step('length');
    await chooseSound();
    step('sound');
    if (closed) {
      return;
    }
    media.duration = duration;
    videoLane = new Lane(media.addSourceBuffer(shown.type), video);
    if (audioTrack) {
      audioLane = new Lane(media.addSourceBuffer(await audioType()), video);
    }
    showSounds();
    showPictures();
    const written = scanner.choices.filter(SubtitleScanner.readable);
    options.onLog(
      `Subtitles: ${
        scanner.choices.map((t) => `${t.language} ${t.codec}`).join(', ') ||
        'none'
      }`,
    );
    options.onSubtitles?.(
      written,
      chooseSubtitle(
        written,
        options.subtitles ?? null,
        audioTrack?.languageCode ?? '',
      ),
      scanner.choices.length - written.length,
    );
    const start =
      options.start > 0 && options.start < duration - 1 ? options.start : 0;
    if (start) {
      video.currentTime = start;
    }
    video.addEventListener('seeking', seeking);
    reached.video = -Infinity;
    runVideo(start).catch(fail);
    runAudio(start).catch(fail);
  };
  const showSounds = () =>
    options.onTracks(
      playable.map(describe),
      audioTrack?.id ?? -1,
      unread.map(describe),
      wanted && describe(wanted),
    );
  const showPictures = () =>
    options.onPictures(
      pictures.map(({track}) => ({
        id: track.id,
        codec: track.codec ?? '',
        width: track.displayWidth,
        height: track.displayHeight,
      })),
      videoTrack?.id ?? -1,
    );
  const audioType = async () =>
    COPIED.has(audioTrack!.codec!)
      ? `audio/mp4; codecs="${await audioTrack!.getCodecParameterString()}"`
      : 'audio/mp4; codecs="opus"';

  function destroy() {
    if (closed) {
      return;
    }
    closed = true;
    options.onLog(tally.line);
    telling.forEach(clearTimeout);
    tally.close();
    clearInterval(trim);
    clearTimeout(seekTimer);
    video.removeEventListener('seeking', seeking);
    video.removeEventListener('playing', shownAt);
    video.removeEventListener('waiting', waited);
    playable = [];
    unread = [];
    input.dispose();
    URL.revokeObjectURL(source);
  }

  media.addEventListener('sourceopen', () => begin().catch(fail), {
    once: true,
  });
  video.src = source;

  return {
    source,
    setAudio(id) {
      const next = playable.find((track) => track.id === id);
      if (!next || next === audioTrack || !audioLane || closed) {
        return;
      }
      audioTrack = next;
      best = next;
      const lane = audioLane;
      const change = async () => {
        audioRun++;
        await chooseSound();
        showSounds();
        await lane.reset();
        lane.buffer.changeType(await audioType());
        await restart(video.currentTime, false);
      };
      change().catch(fail);
    },
    setPicture(id) {
      const next = pictures.find(({track}) => track.id === id);
      if (!next || next.track === videoTrack || !videoLane || closed) {
        return;
      }
      videoTrack = next.track;
      showPictures();
      const lane = videoLane;
      const change = async () => {
        videoRun++;
        audioRun++;
        await lane.reset();
        lane.buffer.changeType(next.type);
        await restart(video.currentTime, true);
      };
      change().catch(fail);
    },
    subtitles: (id, time) => scanner.at(id, time),
    destroy,
  };
}

declare global {
  interface Window {
    tiviRemux?: {open: typeof open};
    tiviSound?: object;
  }
}
window.tiviRemux = {open};
window.tiviSound = sound;
