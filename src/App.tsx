import React, {useCallback, useEffect, useRef, useState} from 'react';
import {AppState, StyleSheet, View} from 'react-native';
import {
  useHideSplashScreenCallback,
  useKeplerBackHandler,
  usePreventHideSplashScreen,
  useTVEventHandler,
} from '@amazon-devices/react-native-kepler';
import {RelaisFilm} from '@amazon-devices/relaisfilm';
import {ServeurCle} from '@amazon-devices/serveurcle';
import {WebView} from '@amazon-devices/webview';
import type {WebViewMethods} from '@amazon-devices/webview/dist/types/WebViewTypes';
import {SEND_BACK, SEND_MENU, WATCH_BACK} from './back';
import {createGateway} from './gateway';
import {PAGE} from './gateway-page';
import {PlayerOverlay} from './player/PlayerOverlay';
import type {PlayerHandle, PlayRequest} from './player/PlayerOverlay';
import type {Report} from './player/useVideoPlayer';
import {createRelay} from './relay';

/** Tells the page that this shell has a native player. */
const ANNOUNCE = `window.__vegaNative=true;${WATCH_BACK}`;

export const App = () => {
  const web = useRef<WebViewMethods | null>(null);
  const backHandler = useKeplerBackHandler();
  const {exitApp} = backHandler;
  usePreventHideSplashScreen();
  const hideSplashScreen = useHideSplashScreenCallback();
  const player = useRef<PlayerHandle | null>(null);
  const [request, setRequest] = useState<PlayRequest | null>(null);
  const [gateway] = useState(() =>
    createGateway(
      ServeurCle,
      (script) => web.current?.injectJavaScript(script),
      PAGE,
    ),
  );
  const [relay] = useState(() =>
    createRelay(script => web.current?.injectJavaScript(script), {
      exit: exitApp,
      film: RelaisFilm,
      play: setRequest,
      command: command => {
        if (command.action === 'stop') {
          setRequest(now => (now?.id === command.id ? null : now));
        } else {
          player.current?.command(command);
        }
      },
      gateway: (message) => gateway.receive(message),
    }),
  );
  const id = request?.id ?? 0;
  const close = useCallback(
    () => setRequest(now => (now?.id === id ? null : now)),
    [id],
  );
  const report = useCallback(
    (what: Report) => {
      relay.report(id, what);
      // The page takes over: next episode, another player or its message.
      if (what.event === 'ended' || what.event === 'error') {
        close();
      }
    },
    [close, id, relay],
  );
  useEffect(() => () => relay.close(), [relay]);
  useEffect(() => {
    const state = AppState.addEventListener('change', (next) =>
      gateway.show(next !== 'background'),
    );
    return () => {
      state.remove();
      gateway.close();
    };
  }, [gateway]);
  useEffect(() => {
    // React Native's own BackHandler does nothing on Vega OS. The native
    // player adds its handler later, which runs first.
    const back = backHandler.addEventListener('hardwareBackPress', () => {
      web.current?.injectJavaScript(SEND_BACK);
      return true;
    });
    return () => back.remove();
  }, [backHandler]);
  useTVEventHandler(({eventType, eventKeyAction}) => {
    // Pressed, not released; the native player covers the page.
    if (eventType === 'menu' && eventKeyAction !== 1 && !request) {
      web.current?.injectJavaScript(SEND_MENU);
    }
  });

  return (
    <View style={styles.container}>
      <WebView
        ref={web}
        style={styles.web}
        source={{uri: 'file:///pkg/assets/index.html'}}
        hasTVPreferredFocus={!request}
        javaScriptEnabled
        // Sources, favourites and progress are saved by the page.
        domStorageEnabled
        // The page handles Back itself and asks to exit on its first screen.
        allowSystemKeyEvents
        mediaPlaybackRequiresUserAction={false}
        mixedContentMode="always"
        onMessage={event => relay.receive(event.nativeEvent.data)}
        injectedJavaScriptBeforeContentLoaded={ANNOUNCE}
        onLoad={() => {
          web.current?.injectJavaScript(ANNOUNCE);
          hideSplashScreen();
        }}
        onError={({nativeEvent}) => {
          console.error(`Page error ${nativeEvent.code}`);
          hideSplashScreen();
        }}
      />
      {request ? (
        <PlayerOverlay
          key={request.id}
          ref={player}
          request={request}
          onReport={report}
          onClose={close}
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: '#000000'},
  web: {flex: 1, backgroundColor: '#000000'},
});
