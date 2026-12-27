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
  AudioSampleSink,
  AudioSampleSource,
  CustomSource,
  EncodedAudioPacketSource,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Input,
  Mp4OutputFormat,
  NullTarget,
  Output,
  StreamTarget,
  type EncodedPacket,
  type InputAudioTrack,
  type InputVideoTrack,
} from 'mediabunny';
import {registerAc3Decoder} from '@mediabunny/ac3';
import {FileReader, SourceError} from './file-reader';
import {PictureWriter, timescaleOf} from './picture-writer';
import {
  chooseSubtitle,
  SubtitleScanner,
  type Cue,
  type SubtitleChoice,
} from './subtitles';

registerAc3Decoder();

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
  onFail(reason: string, cause: 'format' | 'source'): void;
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
const COPIED = new Set(['aac', 'mp3', 'opus', 'flac']);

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
  let pictures: {track: InputVideoTrack; type: string}[] = [];
  let videoRun = 0;
  let audioRun = 0;
  let runStart = 0;
  /** How far each reader has come, in seconds. */
  const reached = {video: 0, audio: 0};
  let videoDone = false;
  let audioDone = false;

  const fail = (error: unknown) => {
    if (closed) {
      return;
    }
    const reason = error instanceof Error ? error.message : String(error);
    destroy();
    options.onFail(reason, error instanceof SourceError ? 'source' : 'format');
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
    reached.video = from;
    videoDone = false;
    const sink = new EncodedPacketSink(track);
    const first =
      (await sink.getKeyPacket(from)) ?? (await sink.getFirstKeyPacket());
    if (!first || !live()) {
      return;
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
      for await (const sample of new AudioSampleSink(track).samples(
        Math.max(0, from),
      )) {
        const {timestamp} = sample;
        if (live()) {
          await samples.add(sample);
        }
        sample.close();
        if (!live()) {
          break;
        }
        await pace('audio', timestamp, live);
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

  const begin = async () => {
    const picture = await input.getPrimaryVideoTrack();
    const sounds = await input.getAudioTracks();
    if (closed) {
      return;
    }
    if (!picture?.codec) {
      throw new Error('No readable picture');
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
      throw new Error(`Picture format ${picture.codec} is not supported`);
    }
    for (const track of sounds) {
      if (
        track.codec &&
        (COPIED.has(track.codec) || (await track.canDecode()))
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
    const best = chooseAudio(sounds, options.languages);
    // The same language in another format first; without any, the picture alone.
    audioTrack = chooseAudio(playable, [
      ...(best?.languageCode && best.languageCode !== 'und'
        ? [best.languageCode]
        : []),
      ...options.languages,
    ]);
    wanted = best && unread.includes(best) ? best : undefined;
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
    clearInterval(trim);
    clearTimeout(seekTimer);
    video.removeEventListener('seeking', seeking);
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
      showSounds();
      const lane = audioLane;
      const change = async () => {
        audioRun++;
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
  }
}
window.tiviRemux = {open};
