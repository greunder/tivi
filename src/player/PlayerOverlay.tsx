import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  AppState,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  useKeplerBackHandler,
  useTVEventHandler,
} from '@amazon-devices/react-native-kepler';
import type {HWEvent} from '@amazon-devices/react-native-kepler';
import {KeplerVideoView} from '@amazon-devices/react-native-w3cmedia';
import {formatTime} from './format';
import {seekStep} from './seek';
import {Report, useVideoPlayer} from './useVideoPlayer';

/** The same times as in the page's player, which this one stands in for. */
const HIDE_CONTROLS_MS = 5000;
const SAME_JUMP_MS = 700;
const COMMIT_MS = 600;
const KEY_UP = 1;
/** One press can arrive both from the page and from React Native. */
const SAME_PRESS_MS = 150;
const SAME_OK_MS = 400;
const ACCENT = '#6EA8FE';

const TEXTS = {
  fr: {restart: 'Depuis le début', film: 'Film'},
  en: {restart: 'From the beginning', film: 'Film'},
};

type Action = 'ok' | 'toggle' | 'back' | 'rewind' | 'forward' | 'up' | 'down';

const TV_EVENTS: Record<string, Action> = {
  left: 'rewind',
  skip_backward: 'rewind',
  right: 'forward',
  skip_forward: 'forward',
  playpause: 'toggle',
  select: 'ok',
  up: 'up',
  down: 'down',
};
/** Key codes of the web view. */
const PAGE_KEYS: Record<number, Action> = {
  13: 'ok',
  27: 'back',
  37: 'rewind',
  38: 'up',
  39: 'forward',
  40: 'down',
  179: 'toggle',
  227: 'rewind',
  228: 'forward',
};

export interface PlayRequest {
  id: number;
  url: string;
  title: string;
  live: boolean;
  /** Language chosen in the settings. */
  language?: 'fr' | 'en';
  /** Seconds per press, and the highlight colour, as chosen in the settings. */
  seekStep?: number;
  accent?: string;
}

export interface PlayerCommand {
  id: number;
  action: string;
  value?: number;
}

export interface PlayerHandle {
  command(command: PlayerCommand): void;
}

interface PlayerOverlayProps {
  request: PlayRequest;
  onReport: (report: Report) => void;
  onClose: () => void;
}

/** The page's own waiting sign: no button and nothing to select. */
const Waiting = ({u}: {u: number}) => {
  const turn = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(turn, {
        toValue: 1,
        duration: 900,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [turn]);
  return (
    <View testID="player-waiting" pointerEvents="none" style={styles.waiting}>
      <Animated.View
        style={[
          styles.ring,
          {
            width: 88 * u,
            height: 88 * u,
            borderRadius: 44 * u,
            borderWidth: 8 * u,
            transform: [
              {
                rotate: turn.interpolate({
                  inputRange: [0, 1],
                  outputRange: ['0deg', '360deg'],
                }),
              },
            ],
          },
        ]}
      />
    </View>
  );
};

/** Darkens the foot of the picture little by little, without a panel. */
const SHADE = Array.from({length: 24}, (_, i) => ((i + 1) / 24) * 0.85);
const Shade = () => (
  <View style={styles.shade} testID="player-shade">
    {SHADE.map((opacity) => (
      <View
        key={opacity}
        style={[
          styles.shadeLine,
          {backgroundColor: `rgba(0, 0, 0, ${opacity})`},
        ]}
      />
    ))}
  </View>
);

export const PlayerOverlay = forwardRef<PlayerHandle, PlayerOverlayProps>(
  ({request, onReport, onClose}, handle) => {
    const {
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
    } = useVideoPlayer(request.url, onReport);
    const texts = TEXTS[request.language ?? 'fr'];
    const accent = request.accent ?? ACCENT;
    // The page showed its controls already: this player starts without.
    const [controlsShown, setControlsShown] = useState(false);
    const [row, setRow] = useState<'bar' | 'restart'>('bar');
    const [target, setTarget] = useState<number>();
    const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const commitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const jump = useRef({presses: 0, last: 0, direction: 0, to: NaN});
    const lastPress = useRef<{action: Action; at: number} | null>(null);
    const closed = useRef(false);
    const backHandler = useKeplerBackHandler();
    const {width} = useWindowDimensions();
    const u = width / 1920;

    const waiting = !started || status === 'loading';
    const shown = started && (controlsShown || status === 'paused');
    /** Read when a key arrives, whatever was drawn when it was handled last. */
    const now = useRef({shown, row, started});
    now.current = {shown, row, started};

    const commit = useCallback(() => {
      if (commitTimer.current) {
        clearTimeout(commitTimer.current);
      }
      const {to} = jump.current;
      jump.current = {...jump.current, presses: 0, to: NaN};
      setTarget(undefined);
      if (Number.isFinite(to)) {
        seekTo(to);
      }
    }, [seekTo]);

    const showControls = useCallback(() => {
      setControlsShown(true);
      if (hideTimer.current) {
        clearTimeout(hideTimer.current);
      }
      hideTimer.current = setTimeout(() => {
        setControlsShown(false);
        setRow('bar');
      }, HIDE_CONTROLS_MS);
    }, []);

    useEffect(
      () => () => {
        for (const timer of [hideTimer, commitTimer]) {
          if (timer.current) {
            clearTimeout(timer.current);
          }
        }
      },
      [],
    );

    const close = useCallback(() => {
      if (!closed.current) {
        closed.current = true;
        onReport({event: 'closed', ...position()});
        onClose();
      }
    }, [onClose, onReport, position]);

    /** The arrows move the mark on the bar, and the film follows by itself. */
    const nudge = useCallback(
      (direction: 1 | -1, at: number) => {
        const {time, duration: end} = position();
        if (!end) {
          return;
        }
        const state = jump.current;
        state.presses =
          at - state.last < SAME_JUMP_MS && state.direction === direction
            ? state.presses + 1
            : 0;
        state.direction = direction;
        state.last = at;
        const from = Number.isFinite(state.to) ? state.to : time;
        const to = from + direction * seekStep(state.presses, request.seekStep);
        // Forward never leads back, even in the last seconds.
        state.to =
          direction > 0
            ? Math.max(from, Math.min(end - 5, to))
            : Math.max(0, to);
        setTarget(state.to);
        if (commitTimer.current) {
          clearTimeout(commitTimer.current);
        }
        commitTimer.current = setTimeout(commit, COMMIT_MS);
      },
      [commit, position, request.seekStep],
    );

    const press = useCallback(
      (action: Action) => {
        const at = Date.now();
        const last = lastPress.current;
        if (
          last?.action === action &&
          at - last.at < (action === 'ok' ? SAME_OK_MS : SAME_PRESS_MS)
        ) {
          return;
        }
        lastPress.current = {action, at};
        if (action === 'back') {
          close();
          return;
        }
        // Nothing to command before the first picture.
        if (!now.current.started) {
          return;
        }
        if (action === 'toggle') {
          toggle();
        } else if (now.current.shown) {
          if (action === 'up' || action === 'down') {
            setRow(action === 'down' && !request.live ? 'restart' : 'bar');
          } else if (action === 'ok') {
            if (now.current.row === 'restart') {
              seekTo(0);
            } else if (Number.isFinite(jump.current.to)) {
              commit();
            } else {
              toggle();
            }
          } else if (!request.live && now.current.row === 'bar') {
            nudge(action === 'forward' ? 1 : -1, at);
          }
        }
        // Hidden, any key only shows them.
        showControls();
      },
      [close, commit, nudge, request.live, seekTo, showControls, toggle],
    );

    useImperativeHandle(
      handle,
      () => ({
        command({action, value}) {
          if (action === 'play') {
            play();
          } else if (action === 'pause') {
            pause();
          } else if (action === 'seek' && typeof value === 'number') {
            seekTo(value);
          } else if (action === 'key' && value && PAGE_KEYS[value]) {
            press(PAGE_KEYS[value]);
          }
        },
      }),
      [pause, play, press, seekTo],
    );

    useEffect(() => {
      const back = backHandler.addEventListener('hardwareBackPress', () => {
        press('back');
        return true;
      });
      // Amazon requires apps to release the player in the background.
      const state = AppState.addEventListener('change', (next) => {
        if (next === 'background') {
          close();
        }
      });
      return () => {
        back.remove();
        state.remove();
      };
    }, [backHandler, close, press]);

    useTVEventHandler((event: HWEvent) => {
      const action = TV_EVENTS[event.eventType];
      if (action && event.eventKeyAction !== KEY_UP) {
        press(action);
      }
    });

    const known = Number.isFinite(duration) && duration > 0;
    const at = target ?? currentTime;
    const share = known ? Math.min(at / duration, 1) : 0;
    const onBar = row === 'bar';
    const bar = (onBar ? 16 : 8) * u;
    const knob = (onBar ? 36 : 24) * u;
    const ring = (onBar ? 8 : 6) * u;

    return (
      <View style={styles.screen} testID="native-player">
        {player ? (
          <KeplerVideoView
            style={StyleSheet.absoluteFill}
            videoPlayer={player}
            showControls={false}
            showCaptions={false}
            scalingmode="fit"
          />
        ) : null}
        <Pressable
          style={StyleSheet.absoluteFill}
          testID="player-surface"
          role="button"
          aria-label="Lecture ou pause"
          accessibilityHint="Affiche les commandes, puis met en pause ou relance"
          hasTVPreferredFocus
          onPress={() => press('ok')}
        />
        {waiting ? <Waiting u={u} /> : null}
        {shown ? (
          <View
            testID="player-controls"
            pointerEvents="none"
            style={StyleSheet.absoluteFill}>
            <Shade />
            <View
              style={[
                styles.foot,
                {left: 64 * u, right: 64 * u, bottom: 36 * u},
              ]}>
              {request.live ? null : (
                <Text style={[styles.text, {fontSize: 28 * u}]}>
                  {texts.film}
                </Text>
              )}
              <Text
                style={[
                  styles.title,
                  {
                    fontSize: 48 * u,
                    lineHeight: 56 * u,
                    // Room for the definition, over the end of the bar.
                    marginRight: size && !request.live ? 260 * u : 0,
                  },
                ]}
                numberOfLines={1}>
                {request.title}
              </Text>
              {request.live ? null : (
                <>
                  <View style={[styles.timeline, {height: 64 * u}]}>
                    {size ? (
                      <Text
                        testID="picture-size"
                        style={[
                          styles.size,
                          {
                            color: accent,
                            fontSize: 24 * u,
                            borderRadius: 6 * u,
                            paddingHorizontal: 14 * u,
                            paddingVertical: 4 * u,
                          },
                        ]}>
                        {size}
                      </Text>
                    ) : null}
                    <View
                      testID={
                        status === 'paused' ? 'state-paused' : 'state-playing'
                      }
                      style={[
                        styles.state,
                        {width: 36 * u, marginRight: 24 * u},
                      ]}>
                      {status === 'paused' ? (
                        [0, 1].map((i) => (
                          <View
                            key={i}
                            style={[
                              styles.pause,
                              {
                                width: 8 * u,
                                height: 28 * u,
                                marginLeft: i * 8 * u,
                              },
                            ]}
                          />
                        ))
                      ) : (
                        <View
                          style={[
                            styles.triangle,
                            {
                              borderTopWidth: 14 * u,
                              borderBottomWidth: 14 * u,
                              borderLeftWidth: 24 * u,
                            },
                          ]}
                        />
                      )}
                    </View>
                    <View style={styles.seek}>
                      <View
                        style={[
                          styles.track,
                          {height: bar, borderRadius: 8 * u},
                        ]}>
                        <View
                          style={[
                            styles.fill,
                            {width: `${share * 100}%`, backgroundColor: accent},
                          ]}
                        />
                      </View>
                      <View
                        style={[
                          styles.knob,
                          {
                            left: `${share * 100}%`,
                            width: knob + 2 * ring,
                            height: knob + 2 * ring,
                            marginLeft: -(knob / 2 + ring),
                            borderRadius: knob,
                            borderWidth: ring,
                            borderColor: onBar
                              ? '#FFFFFF'
                              : 'rgba(255, 255, 255, 0.55)',
                            backgroundColor: accent,
                          },
                        ]}
                      />
                    </View>
                  </View>
                  <View
                    style={[styles.row, {paddingLeft: 60 * u, height: 96 * u}]}>
                    <Text style={[styles.text, {fontSize: 24 * u}]}>
                      {known
                        ? `${formatTime(at)} / ${formatTime(duration)}`
                        : formatTime(at)}
                    </Text>
                    <View
                      testID="player-restart"
                      aria-selected={!onBar}
                      style={[
                        styles.pill,
                        {
                          height: 72 * u,
                          borderRadius: 36 * u,
                          paddingHorizontal: 32 * u,
                        },
                        onBar ? null : {backgroundColor: '#FFFFFF'},
                      ]}>
                      <Text
                        style={[
                          styles.text,
                          {fontSize: 24 * u},
                          onBar ? null : styles.chosen,
                        ]}>
                        {texts.restart}
                      </Text>
                    </View>
                  </View>
                </>
              )}
            </View>
          </View>
        ) : null}
      </View>
    );
  },
);

const styles = StyleSheet.create({
  screen: {...StyleSheet.absoluteFillObject, backgroundColor: '#000000'},
  waiting: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    borderColor: 'rgba(255, 255, 255, 0.25)',
    borderTopColor: '#FFFFFF',
  },
  shade: {position: 'absolute', left: 0, right: 0, bottom: 0, height: '45%'},
  shadeLine: {flex: 1},
  foot: {position: 'absolute'},
  title: {color: '#FFFFFF', fontWeight: '600'},
  text: {color: '#FFFFFF'},
  size: {
    position: 'absolute',
    right: 0,
    bottom: '100%',
    fontWeight: '600',
    backgroundColor: 'rgba(8, 10, 16, 0.78)',
  },
  chosen: {color: '#0B0F17'},
  timeline: {flexDirection: 'row', alignItems: 'center'},
  state: {flexDirection: 'row', alignItems: 'center'},
  pause: {backgroundColor: '#FFFFFF'},
  triangle: {
    width: 0,
    height: 0,
    borderTopColor: 'transparent',
    borderBottomColor: 'transparent',
    borderLeftColor: '#FFFFFF',
  },
  seek: {flex: 1, justifyContent: 'center'},
  track: {backgroundColor: 'rgba(255, 255, 255, 0.28)', overflow: 'hidden'},
  fill: {height: '100%'},
  knob: {position: 'absolute'},
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pill: {justifyContent: 'center', backgroundColor: 'rgba(70, 76, 90, 0.75)'},
});
