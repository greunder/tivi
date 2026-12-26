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
  expect(screen.getByText('Film 1')).toBeTruthy();

  last().duration = 100;
  await post({type: 'player', action: 'seek', id: 1, value: 40});
  expect(last().currentTime).toBe(40);
  await post({type: 'player', action: 'pause', id: 1});
  expect(last().paused).toBe(true);
  await post({type: 'player', action: 'play', id: 1});
  expect(last().paused).toBe(false);
});

test('answers the remote once per press', async () => {
  render(<App />);
  await play(1);
  last().duration = 100;
  await key(1, 228);
  // The same press, also delivered by React Native, must not count twice.
  await key(1, 228);
  expect(last().currentTime).toBe(10);
  now += 500;
  await key(1, 37);
  expect(last().currentTime).toBe(0);
  fireEvent.press(screen.getByTestId('player-surface'));
  expect(last().paused).toBe(true);
});

test('OK shows hidden controls without pausing, then presses the button', async () => {
  jest.useFakeTimers({doNotFake: ['Date']});
  try {
    render(<App />);
    await play(1);
    act(() => last().emit('playing'));
    await act(async () => jest.advanceTimersByTime(4100));
    expect(screen.queryByTestId('player-button')).toBeNull();
    await key(1, 13);
    // The same press, delivered twice.
    now += 200;
    fireEvent.press(screen.getByTestId('player-surface'));
    expect(last().paused).toBe(false);
    expect(screen.getByTestId('player-button')).toBeTruthy();
    now += 1000;
    await key(1, 13);
    expect(last().paused).toBe(true);
    // The remote's own key works whatever the screen shows.
    now += 1000;
    await key(1, 179);
    expect(last().paused).toBe(false);
  } finally {
    jest.useRealTimers();
  }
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
