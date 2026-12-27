import {useCallback, useEffect, useRef, useState} from 'react';
import {VideoPlayer} from '@amazon-devices/react-native-w3cmedia';

export type PlayerStatus = 'loading' | 'playing' | 'paused' | 'ended' | 'error';

export type PlayerEvent =
  | 'playing'
  | 'pause'
  | 'timeupdate'
  | 'seeked'
  | 'ended'
  | 'error'
  | 'closed';

export interface Report {
  event: PlayerEvent;
  time: number;
  /** Unknown or endless durations are null: JSON has no NaN or Infinity. */
  duration: number | null;
}

// The device has few video decoders, so a player must be fully released
// before the next one is initialized.
let lastRelease: Promise<void> = Promise.resolve();

// Without Dolby on the TV's audio output, or a decoder for the video, Vega OS
// reads the file's header and then waits forever without an error.
export const START_MS = 30000;
export const START_AFTER_HEADER_MS = 8000;

const finite = (value: number) => (Number.isFinite(value) ? value : null);

export const useVideoPlayer = (
  url: string,
  report: (report: Report) => void,
) => {
  const [player, setPlayer] = useState<VideoPlayer | null>(null);
  const [status, setStatus] = useState<PlayerStatus>('loading');
  /** The film was seen to advance: 'playing' alone also comes when it does not. */
  const [started, setStarted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(NaN);
  /** The decoded picture, "1920 × 1080". */
  const [size, setSize] = useState('');
  const ready = useRef<VideoPlayer | null>(null);
  const reporter = useRef(report);
  reporter.current = report;

  useEffect(() => {
    let cancelled = false;
    let failed = false;
    let lastSecond = -1;
    const video = new VideoPlayer();
    const tell = (event: PlayerEvent) =>
      reporter.current({
        event,
        time: finite(video.currentTime) ?? 0,
        duration: finite(video.duration),
      });
    let stalled: ReturnType<typeof setTimeout> | null = null;
    let lastTime = NaN;
    const unwatch = () => {
      if (stalled) {
        clearTimeout(stalled);
        stalled = null;
      }
    };
    const watch = (ms: number) => {
      unwatch();
      stalled = setTimeout(fail, ms);
    };
    const fail = () => {
      unwatch();
      if (!cancelled && !failed) {
        failed = true;
        setStatus('error');
        reporter.current({event: 'error', time: 0, duration: null});
      }
    };
    const on = (type: string, handler: () => void) =>
      video.addEventListener(type, () => {
        if (!cancelled) {
          handler();
        }
      });
    on('playing', () => {
      setStatus('playing');
      tell('playing');
    });
    on('waiting', () => setStatus('loading'));
    on('pause', () => {
      setStatus(video.ended ? 'ended' : 'paused');
      if (!video.ended) {
        tell('pause');
      }
    });
    on('ended', () => {
      setStatus('ended');
      tell('ended');
    });
    on('timeupdate', () => {
      // Only small steps are playback: 'playing' also comes when nothing plays,
      // and a seek moves the time as well.
      const step = video.currentTime - lastTime;
      lastTime = video.currentTime;
      if (step > 0 && step < 2) {
        setStarted(true);
        unwatch();
      }
      setCurrentTime(video.currentTime);
      // Once a second is enough for the page.
      const second = Math.floor(video.currentTime);
      if (second !== lastSecond) {
        lastSecond = second;
        tell('timeupdate');
      }
    });
    on('seeked', () => {
      setCurrentTime(video.currentTime);
      setStatus(video.paused ? 'paused' : 'playing');
      tell('seeked');
    });
    let opened = false;
    const measure = () =>
      setSize(
        video.videoWidth && video.videoHeight
          ? `${video.videoWidth} × ${video.videoHeight}`
          : '',
      );
    on('resize', measure);
    on('playing', measure);
    const header = () => {
      measure();
      setDuration(video.duration);
      if (!opened) {
        opened = true;
        watch(START_AFTER_HEADER_MS);
      }
    };
    // Some files only announce themselves with the second one.
    on('loadedmetadata', header);
    on('durationchange', header);
    on('error', fail);

    const started = lastRelease.then(async () => {
      if (cancelled) {
        return;
      }
      await video.initialize();
      if (cancelled) {
        return;
      }
      ready.current = video;
      video.src = url;
      watch(START_MS);
      setPlayer(video);
      await video.play();
    });
    started.catch(fail);

    return () => {
      cancelled = true;
      unwatch();
      const initialized = ready.current === video;
      ready.current = null;
      if (initialized) {
        video.pause();
      }
      lastRelease = started
        .catch(() => undefined)
        .then(() => video.deinitialize())
        .catch(() => undefined);
    };
  }, [url]);

  const play = useCallback(() => {
    const video = ready.current;
    if (video?.ended) {
      video.currentTime = 0;
    }
    video?.play().catch(() => undefined);
  }, []);
  const pause = useCallback(() => ready.current?.pause(), []);
  const toggle = useCallback(() => {
    const video = ready.current;
    if (video) {
      video.paused || video.ended ? play() : pause();
    }
  }, [play, pause]);
  const seekTo = useCallback((seconds: number) => {
    const video = ready.current;
    if (!video || !Number.isFinite(video.duration)) {
      return;
    }
    const target = Math.min(Math.max(seconds, 0), video.duration);
    video.currentTime = target;
    setCurrentTime(target);
  }, []);
  const position = useCallback(
    () => ({
      time: finite(ready.current?.currentTime ?? 0) ?? 0,
      duration: finite(ready.current?.duration ?? NaN),
    }),
    [],
  );

  return {
    player,
    status,
    started,
    currentTime,
    duration,
    size,
    play,
    pause,
    toggle,
    seekTo,
    position,
  };
};
