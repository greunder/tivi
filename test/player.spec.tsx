import React from 'react';
import {act, fireEvent, render, screen} from '@testing-library/react-native';
import * as media from '@amazon-devices/react-native-w3cmedia';
import {App} from '../src/App';
import {START_AFTER_HEADER_MS} from '../src/player/useVideoPlayer';
import {formatTime} from '../src/player/format';

// The mock in test/__mocks__ also exports what it created.
const {__players: players, __calls: calls} = media as unknown as {
  __players: any[];
  __calls: string[];
};
const flush = () => act(async () => {});
const web = () => screen.getByTestId('web', {includeHiddenElements: true});
const post = (message: object) =>
  act(async () => {
    web().props.onMessage({nativeEvent: {data: JSON.stringify(message)}});
  });
const play = (id: number, url = `http://tv.example/${id}.mkv`) =>
  post({type: 'play', id, url, title: `Film ${id}`, live: false});
const key = (id: number, value: number) =>
  post({type: 'player', action: 'key', id, value});
const last = () => players[players.length - 1];
const shown = () => screen.queryByTestId('native-player') !== null;

let now = 1e6;
beforeEach(() => {
  now += 1e6;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
});
afterEach(async () => {
  await flush();
  jest.restoreAllMocks();
});

test('opens a file over the page and follows its commands', async () => {
  render(<App />);
  expect(shown()).toBe(false);
  await play(1);
  expect(last().src).toBe('http://tv.example/1.mkv');
  expect(last().paused).toBe(false);

  last().duration = 100;
  await post({type: 'player', action: 'seek', id: 1, value: 40});
  expect(last().currentTime).toBe(40);
  await post({type: 'player', action: 'pause', id: 1});
  expect(last().paused).toBe(true);
  await post({type: 'player', action: 'play', id: 1});
  expect(last().paused).toBe(false);
});

/** Two small steps of the clock: only then does the film really play. */
const start = (duration = 100) =>
  act(async () => {
    last().duration = duration;
    last().emit('loadedmetadata');
    last().emit('playing');
    for (const time of [0.2, 0.4]) {
      last().currentTime = time;
      last().emit('timeupdate');
    }
  });
const controls = () => screen.queryByTestId('player-controls');
const wait = (ms: number) =>
  act(async () => {
    now += ms;
    jest.advanceTimersByTime(ms);
  });

describe('controls', () => {
  beforeEach(() => jest.useFakeTimers({doNotFake: ['Date']}));
  afterEach(() => jest.useRealTimers());

  test('the definition is the decoded one, and absent until it is known', async () => {
    render(<App />);
    await play(1);
    await start();
    await key(1, 13);
    expect(controls()).not.toBeNull();
    expect(screen.queryByTestId('picture-size')).toBeNull();
    last().videoWidth = 1920;
    last().videoHeight = 800;
    await act(async () => last().emit('resize'));
    expect(screen.getByTestId('picture-size')).toHaveTextContent('1920 × 800');
  });

  test('while it opens there is only the waiting sign, whatever is pressed', async () => {
    render(<App />);
    await play(1);
    for (const code of [13, 37, 38, 39, 40, 179]) {
      now += 1000;
      await key(1, code);
      expect(controls()).toBeNull();
      expect(screen.queryByText('Film 1')).toBeNull();
      expect(screen.getByTestId('player-waiting')).toBeTruthy();
    }
    expect(last().paused).toBe(false);
    // Said to play, though nothing moves: as in the photo of a black screen.
    await act(async () => last().emit('playing'));
    expect(screen.getByTestId('player-waiting')).toBeTruthy();
    await start();
    expect(screen.queryByTestId('player-waiting')).toBeNull();
    expect(controls()).toBeNull();
  });

  test('the first key only shows the bar, OK then pauses', async () => {
    render(<App />);
    await play(1);
    await start();
    await key(1, 13);
    // The same press, delivered twice.
    now += 200;
    fireEvent.press(screen.getByTestId('player-surface'));
    expect(last().paused).toBe(false);
    expect(controls()).toBeTruthy();
    expect(screen.getByText('Film 1')).toBeTruthy();
    now += 1000;
    await key(1, 13);
    expect(last().paused).toBe(true);
    await wait(9000);
    expect(screen.getByTestId('state-paused')).toBeTruthy();
    // The remote's own key works whatever the screen shows.
    await key(1, 179);
    expect(last().paused).toBe(false);
    await wait(5100);
    expect(controls()).toBeNull();
  });

  test('the arrows choose a place, by the step of the settings, then the film goes there', async () => {
    render(<App />);
    await post({
      type: 'play',
      id: 1,
      url: 'http://tv.example/1.avi',
      title: 'Film 1',
      live: false,
      seekStep: 30,
      accent: '#ff0000',
    });
    await start(1000);
    await key(1, 39);
    expect(last().currentTime).toBe(0.4);
    await wait(1000);
    await key(1, 39);
    // The same press, also delivered by React Native, must not count twice.
    await key(1, 39);
    await wait(300);
    await key(1, 39);
    expect(last().currentTime).toBe(0.4);
    expect(screen.getByText('1:00 / 16:40')).toBeTruthy();
    await wait(700);
    expect(last().currentTime).toBeCloseTo(60.4);
  });

  test('Down leads to what is under the bar, Up back to it', async () => {
    render(<App />);
    await play(1);
    await start();
    await key(1, 40);
    now += 1000;
    await key(1, 40);
    expect(screen.getByTestId('player-restart').props['aria-selected']).toBe(
      true,
    );
    now += 1000;
    await key(1, 13);
    expect(last().currentTime).toBe(0);
    expect(last().paused).toBe(false);
    now += 1000;
    await key(1, 38);
    now += 1000;
    await key(1, 13);
    expect(last().paused).toBe(true);
  });
});

test('Back leaves the player and releases it', async () => {
  render(<App />);
  await play(1);
  const id = last().id;
  await key(1, 27);
  await flush();
  expect(shown()).toBe(false);
  expect(calls).toContain(`deinit${id}`);
});

test('releases one player before the next starts', async () => {
  render(<App />);
  await play(1);
  const first = last().id;
  await play(2);
  await flush();
  expect(calls.indexOf(`deinit${first}`)).toBeLessThan(
    calls.indexOf(`init${last().id}`),
  );
  // A late stop for the first film leaves the second alone.
  await post({type: 'player', action: 'stop', id: 1});
  expect(shown()).toBe(true);
  await post({type: 'player', action: 'stop', id: 2});
  expect(shown()).toBe(false);
});

test('gives the page back at the end or on an error', async () => {
  render(<App />);
  await play(1);
  act(() => last().emit('ended'));
  expect(shown()).toBe(false);
  await play(2);
  act(() => last().emit('error'));
  expect(shown()).toBe(false);
});

test('opens only web addresses', async () => {
  render(<App />);
  await play(1, 'file:///etc/passwd');
  expect(shown()).toBe(false);
});

test('formats times', () => {
  expect([0, 65, 3725, NaN].map(formatTime)).toEqual([
    '0:00',
    '1:05',
    '1:02:05',
    '--:--',
  ]);
});

test('gives up on a file that opens but never plays', async () => {
  jest.useFakeTimers();
  try {
    render(<App />);
    await play(1);
    await act(async () => last().emit('loadedmetadata'));
    // A seek moves the time, but is not playback.
    last().currentTime = 40;
    await act(async () => last().emit('timeupdate'));
    await act(async () => jest.advanceTimersByTime(START_AFTER_HEADER_MS + 1));
    expect(shown()).toBe(false);

    await play(2);
    await act(async () => last().emit('loadedmetadata'));
    for (const time of [0.2, 0.4]) {
      last().currentTime = time;
      await act(async () => last().emit('timeupdate'));
    }
    await act(async () => jest.advanceTimersByTime(START_AFTER_HEADER_MS + 1));
    expect(shown()).toBe(true);
  } finally {
    jest.useRealTimers();
  }
});
