const React = require('react');
const {View} = require('react-native');

const injected = [];
module.exports = {
  /** The scripts sent to the page, in order. */
  injected,
  WebView: React.forwardRef((props, ref) => {
    React.useImperativeHandle(ref, () => ({injectJavaScript: (script) => injected.push(script)}));
    return React.createElement(View, {...props, testID: 'web'});
  }),
};
