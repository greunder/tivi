/**
 * @jest-environment node
 */
import {SEND_BACK, WATCH_BACK} from '../src/back';

/** A page just large enough for the two scripts. */
function page() {
  let now = 10000;
  const seen: string[] = [];
  const watchers: ((e: any) => void)[] = [];
  const dispatch = (e: any) => {
    let stopped = false;
    e.preventDefault = () => undefined;
    e.stopImmediatePropagation = () => {
      stopped = true;
    };
    if (e.type === 'keydown') {
      watchers.forEach((watch) => watch(e));
    }
    if (!stopped) {
      seen.push(e.type);
    }
  };
  const window: any = {
    addEventListener: (_: string, watch: any) => watchers.push(watch),
  };
  class KeyboardEvent {
    constructor(public type: string) {}
  }
  const run = (script: string) =>
    // eslint-disable-next-line no-new-func
    new Function('window', 'document', 'KeyboardEvent', 'Date', script)(
      window,
      {activeElement: {dispatchEvent: dispatch}},
      KeyboardEvent,
      {now: () => now},
    );
  run(WATCH_BACK);
  run(WATCH_BACK);
  return {
    seen,
    wait: (ms: number) => {
      now += ms;
    },
    fromApp: () => run(SEND_BACK),
    fromWebView: (repeat = false) =>
      dispatch({type: 'keydown', keyCode: 27, repeat}),
  };
}

test('the page gets a press that only the app received', () => {
  const p = page();
  p.fromApp();
  expect(p.seen).toEqual(['keydown', 'keyup']);
});

test('a press that arrives both ways counts once, in either order', () => {
  const first = page();
  first.fromWebView();
  first.wait(50);
  first.fromApp();
  expect(first.seen).toEqual(['keydown']);
  const second = page();
  second.fromApp();
  second.wait(50);
  second.fromWebView();
  expect(second.seen).toEqual(['keydown', 'keyup']);
});

test('two separate presses both count', () => {
  const p = page();
  p.fromApp();
  p.wait(600);
  p.fromApp();
  expect(p.seen.filter((type) => type === 'keydown')).toHaveLength(2);
});
