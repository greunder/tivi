import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  AppState,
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
import {PlayerStatus, Report, useVideoPlayer} from './useVideoPlayer';

const SEEK_SECONDS = 10;
const HIDE_CONTROLS_MS = 4000;
const KEY_UP = 1;
/** One press can arrive both from the page and from React Native. */
const SAME_PRESS_MS = 150;

const STATUS_LABEL: Record<PlayerStatus, string> = {
  loading: 'Chargement…',
  playing: 'Lecture',
  paused: 'En pause',
  ended: 'Terminé',
  error: 'Lecture impossible',
};

type Action = 'toggle' | 'back' | 'rewind' | 'forward' | 'show';

const TV_EVENTS: Record<string, Action> = {
  left: 'rewind',
  skip_backward: 'rewind',
  right: 'forward',
  skip_forward: 'forward',
  playpause: 'toggle',
  select: 'toggle',
  up: 'show',
  down: 'show',
};
/** Key codes of the web view. */
const PAGE_KEYS: Record<number, Action> = {
  13: 'toggle',
  27: 'back',
  37: 'rewind',
  38: 'show',
  39: 'forward',
  40: 'show',
  179: 'toggle',
  227: 'rewind',
  228: 'forward',
};

export interface PlayRequest {
  id: number;
  url: string;
  title: string;
  live: boolean;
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

export const PlayerOverlay = forwardRef<PlayerHandle, PlayerOverlayProps>(
  ({request, onReport, onClose}, handle) => {
    const {
      player,
      status,
      currentTime,
      duration,
      play,
      pause,
      toggle,
      seekTo,
      seekBy,
      position,
    } = useVideoPlayer(request.url, onReport);
    const [controlsShown, setControlsShown] = useState(true);
    const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastPress = useRef<{action: Action; at: number} | null>(null);
    const closed = useRef(false);
    const backHandler = useKeplerBackHandler();
    const {width} = useWindowDimensions();
    const u = width / 1920;

    const showControls = useCallback(() => {
      setControlsShown(true);
      if (hideTimer.current) {
        clearTimeout(hideTimer.current);
      }
      hideTimer.current = setTimeout(
        () => setControlsShown(false),
        HIDE_CONTROLS_MS,
      );
    }, []);

    useEffect(() => {
      showControls();
      return () => {
        if (hideTimer.current) {
          clearTimeout(hideTimer.current);
        }
      };
    }, [showControls]);

    const close = useCallback(() => {
      if (!closed.current) {
        closed.current = true;
        onReport({event: 'closed', ...position()});
        onClose();
      }
    }, [onClose, onReport, position]);

    const press = useCallback(
      (action: Action) => {
        const at = Date.now();
        const last = lastPress.current;
        if (last?.action === action && at - last.at < SAME_PRESS_MS) {
          return;
        }
        lastPress.current = {action, at};
        if (action === 'back') {
          close();
          return;
        }
        if (action === 'toggle') {
          toggle();
        } else if (action !== 'show' && !request.live) {
          seekBy(action === 'forward' ? SEEK_SECONDS : -SEEK_SECONDS);
        }
        showControls();
      },
      [close, request.live, seekBy, showControls, toggle],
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
      const state = AppState.addEventListener('change', next => {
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

    const progress =
      Number.isFinite(duration) && duration > 0
        ? Math.min(currentTime / duration, 1)
        : 0;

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
          accessibilityHint="Met la vidéo en pause ou la relance"
          hasTVPreferredFocus
          onPress={() => press('toggle')}
        />
        {controlsShown || status !== 'playing' ? (
          <View
            testID="player-controls"
            pointerEvents="none"
            style={[
              styles.controls,
              {paddingHorizontal: 96 * u, paddingVertical: 54 * u},
            ]}>
            <Text style={[styles.title, {fontSize: 44 * u}]} numberOfLines={1}>
              {request.title}
            </Text>
            <Text style={[styles.hint, {fontSize: 28 * u, marginTop: 8 * u}]}>
              {STATUS_LABEL[status]}
            </Text>
            {request.live ? null : (
              <>
                <View
                  style={[
                    styles.track,
                    {
                      height: 8 * u,
                      borderRadius: 4 * u,
                      marginVertical: 20 * u,
                    },
                  ]}>
                  <View style={[styles.fill, {width: `${progress * 100}%`}]} />
                </View>
                <View style={styles.row}>
                  <Text style={[styles.title, {fontSize: 28 * u}]}>
                    {formatTime(currentTime)} / {formatTime(duration)}
                  </Text>
                  <Text style={[styles.hint, {fontSize: 28 * u}]}>
                    OK : pause · Gauche/droite : {SEEK_SECONDS} s · Retour :
                    quitter
                  </Text>
                </View>
              </>
            )}
          </View>
        ) : null}
      </View>
    );
  },
);

const styles = StyleSheet.create({
  screen: {...StyleSheet.absoluteFillObject, backgroundColor: '#000000'},
  controls: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(11, 15, 23, 0.85)',
  },
  title: {color: '#FFFFFF', fontWeight: '600'},
  hint: {color: '#AAB4C8'},
  row: {flexDirection: 'row', justifyContent: 'space-between'},
  track: {backgroundColor: '#2A3344', overflow: 'hidden'},
  fill: {height: '100%', backgroundColor: '#6EA8FE'},
});
