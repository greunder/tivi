const React = require('react');
const {View} = require('react-native');

const calls = [];
const players = [];

class VideoPlayer {
  constructor() {
    this.listeners = {};
    this.paused = true;
    this.ended = false;
    this.currentTime = 0;
    this.duration = NaN;
    this.id = players.push(this);
  }
  addEventListener(type, listener) {
    (this.listeners[type] ??= []).push(listener);
  }
  emit(type) {
    (this.listeners[type] ?? []).forEach((listener) => listener());
  }
  async initialize() {
    calls.push(`init${this.id}`);
  }
  async deinitialize() {
    calls.push(`deinit${this.id}`);
  }
  async play() {
    this.paused = false;
    this.ended = false;
    this.emit('playing');
  }
  pause() {
    this.paused = true;
    this.emit('pause');
  }
}

module.exports = {
  VideoPlayer,
  KeplerVideoView: (props) =>
    React.createElement(View, {testID: 'video-view', style: props.style}),
  __calls: calls,
  __players: players,
};
