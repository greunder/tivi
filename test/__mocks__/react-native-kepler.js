const exitApp = jest.fn();
const hideSplash = jest.fn();
const backListeners = [];
let tvListener;
const backHandler = {
  exitApp,
  addEventListener: (_, listener) => {
    backListeners.unshift(listener);
    return {
      remove: () => backListeners.splice(backListeners.indexOf(listener), 1),
    };
  },
};
module.exports = {
  exitApp,
  hideSplash,
  /** Like the system: the app closes unless a listener takes the press. */
  pressBack: () => {
    if (!backListeners.some((listener) => listener() === true)) {
      exitApp();
    }
  },
  useTVEventHandler: (listener) => {
    tvListener = listener;
  },
  /** Sends a key to whoever asked for them last. */
  pressTv: (eventType, eventKeyAction = 0) =>
    tvListener({eventType, eventKeyAction}),
  useKeplerBackHandler: () => backHandler,
  usePreventHideSplashScreen: () => {},
  useHideSplashScreenCallback: () => hideSplash,
};
