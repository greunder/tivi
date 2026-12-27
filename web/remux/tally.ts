/**
 * How a film really played on this TV, in one line for the diagnostics: a slow
 * server, a busy page, a heavy sound and lost pictures look alike on screen.
 */
export interface Work {
  /** Bytes of the film received so far. */
  received: number;
  /** Milliseconds: for the server to begin, for its data, and to the page. */
  times: {blocks: number; waited: number; carried: number; passed: number};
  /** Milliseconds before each answer of the server. */
  answers: number[];
  /** How the film comes, when not straight to the page. */
  relayed: string;
}
const TICK = 250;
/** Later than this, the page was held up long enough to be seen. */
const HELD = 100;

export class Tally {
  private readonly begun = performance.now();
  private shown = 0;
  private from = 0;
  private pauses = 0;
  private paused = 0;
  private pausedAt = 0;
  private held = 0;
  private longest = 0;
  private due = this.begun + TICK;
  private lost = 0;
  private drawn = 0;
  /** Milliseconds of work on the sound, and seconds of sound it gave. */
  readonly sound = {name: '', work: 0, seconds: 0};
  private readonly tick = setInterval(() => {
    const now = performance.now();
    const late = now - this.due;
    if (late > HELD) {
      this.held += late;
      this.longest = Math.max(this.longest, late);
    }
    this.due = now + TICK;
  }, TICK);

  constructor(private video: HTMLVideoElement, private work: () => Work) {
    video.addEventListener('playing', this.playing);
    video.addEventListener('waiting', this.waiting);
    video.addEventListener('seeking', this.playing);
  }
  private readonly playing = () => {
    if (!this.shown && !this.video.seeking) {
      this.shown = performance.now();
      this.from = this.work().received;
      // Reading the index held the page up too: that is part of the start.
      this.held = this.longest = 0;
      ({lost: this.lost, drawn: this.drawn} = this.pictures());
    }
    if (this.pausedAt) {
      this.paused += performance.now() - this.pausedAt;
      this.pausedAt = 0;
    }
  };
  private readonly waiting = () => {
    if (this.shown && !this.video.seeking && !this.pausedAt) {
      this.pauses++;
      this.pausedAt = performance.now();
    }
  };
  private pictures() {
    const {droppedVideoFrames: lost = 0, totalVideoFrames: drawn = 0} =
      this.video.getVideoPlaybackQuality?.() ?? {};
    return {lost, drawn};
  }

  get line(): string {
    const now = performance.now();
    const seconds = (ms: number) => (ms / 1000).toFixed(1);
    if (!this.shown) {
      return `Film: no picture after ${seconds(now - this.begun)} s`;
    }
    const span = Math.max(1, now - this.shown);
    const {received, times, answers, relayed} = this.work();
    const {lost, drawn} = this.pictures();
    const paused = this.paused + (this.pausedAt ? now - this.pausedAt : 0);
    const parts = [
      `picture after ${seconds(this.shown - this.begun)} s`,
      `${(((received - this.from) * 8) / span / 1000).toFixed(
        1,
      )} Mb/s over ${Math.round(span / 1000)} s`,
      `${this.pauses} pauses, ${seconds(paused)} s`,
      `${lost - this.lost} of ${drawn - this.drawn} pictures lost`,
      `page held ${Math.round((100 * this.held) / span)}%, ${seconds(
        this.longest,
      )} s at most`,
    ];
    if (answers.length) {
      parts.push(
        `${answers.length} openings, answered in ${seconds(
          answers.reduce((sum, ms) => sum + ms, 0) / answers.length,
        )} s, ${seconds(Math.max(...answers))} s at most${relayed}`,
      );
    }
    const {name, work, seconds: heard} = this.sound;
    if (work > 0 && heard > 0) {
      parts.push(`sound ${name} at ${((heard * 1000) / work).toFixed(1)}x`);
    }
    if (times.blocks) {
      const each = (ms: number) => (ms / times.blocks / 1000).toFixed(2);
      parts.push(
        `each block: server ${each(times.waited)} s, data ${each(
          times.carried,
        )} s, to the page ${each(times.passed)} s`,
      );
    }
    return `Film: ${parts.join('; ')}`;
  }
  close() {
    clearInterval(this.tick);
    this.video.removeEventListener('playing', this.playing);
    this.video.removeEventListener('waiting', this.waiting);
    this.video.removeEventListener('seeking', this.playing);
  }
}
