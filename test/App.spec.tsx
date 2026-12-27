import React from 'react';
import {act, render, screen} from '@testing-library/react-native';
import * as kepler from '@amazon-devices/react-native-kepler';
import {App} from '../src/App';

// The mock in test/__mocks__ also exports its spies.
const {exitApp, hideSplash, pressBack} = kepler as unknown as Record<
  string,
  jest.Mock
>;

test('shows the packaged page with the settings the player needs', () => {
  render(<App />);
  expect(screen.getByTestId('web').props).toMatchObject({
    source: {uri: 'file:///pkg/assets/index.html'},
    allowSystemKeyEvents: true,
    domStorageEnabled: true,
    javaScriptEnabled: true,
    mediaPlaybackRequiresUserAction: false,
  });
});

test('hides the splash screen after loading and exits on request', () => {
  render(<App />);
  const web = screen.getByTestId('web');
  act(() => web.props.onLoad());
  expect(hideSplash).toHaveBeenCalled();
  act(() => web.props.onMessage({nativeEvent: {data: '{"type":"exit"}'}}));
  expect(exitApp).toHaveBeenCalled();
});

test('Back goes to the page instead of closing the app', () => {
  render(<App />);
  exitApp.mockClear();
  act(() => pressBack());
  expect(exitApp).not.toHaveBeenCalled();
});
