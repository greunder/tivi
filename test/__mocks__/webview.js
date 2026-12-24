const React = require('react');
const {View} = require('react-native');

module.exports = {
  WebView: React.forwardRef((props, ref) => {
    React.useImperativeHandle(ref, () => ({injectJavaScript: () => {}}));
    return React.createElement(View, {...props, testID: 'web'});
  }),
};
