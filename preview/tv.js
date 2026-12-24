// Runs the packaged page in a browser: local server for the network, buttons for the remote.
{
const token = document.currentScript.dataset.token;
const shell = (message) => parent.postMessage({ tivi: message }, '*');
const outside = (url) => /^https?:/.test(url.protocol) && url.origin !== location.origin;
const through = (url) => `${location.origin}/net/${token}?u=${encodeURIComponent(url)}`;

// The network: the browser may not read an IPTV server's replies, the local server may.
const pageFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input, location.href);
  if (!outside(url)) return pageFetch(input, init);
  const response = await pageFetch(through(url.href), init);
  if (response.headers.has('x-net-error')) throw new TypeError('Failed to fetch');
  // Addresses inside a playlist start from where the last redirect led.
  const final = response.headers.get('x-net-url');
  if (final) Object.defineProperty(response, 'url', { value: decodeURIComponent(final) });
  return response;
};
const src = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
Object.defineProperty(HTMLMediaElement.prototype, 'src', { ...src, set(value) {
  let url;
  try { url = new URL(value, location.href); } catch {}
  src.set.call(this, url && outside(url) ? through(url.href) : value);
} });
// A browser may refuse sound until the page is touched: start muted instead.
const play = HTMLMediaElement.prototype.play;
HTMLMediaElement.prototype.play = function () {
  return play.call(this).catch((error) => {
    if (error.name !== 'NotAllowedError' || this.muted) throw error;
    this.muted = true;
    shell({ muted: true });
    return play.call(this);
  });
};

// The app's shell and the remote ----------------------------------------------
window.ReactNativeWebView = { postMessage(text) { if (JSON.parse(text).type === 'exit') shell({ exit: true }); } };
const CODES = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Enter: 13, GoBack: 27, MediaPlayPause: 179, MediaRewind: 227, MediaFastForward: 228 };
const event = (type, key, repeat) => {
  const e = new KeyboardEvent(type, { key, bubbles: true, cancelable: true, repeat });
  for (const name of ['keyCode', 'which']) Object.defineProperty(e, name, { value: CODES[key] });
  return e;
};
const isText = (el) => el?.matches?.('input:not([type=range],[type=checkbox],[type=radio]),textarea');
function press(key, repeat) {
  if (document.activeElement === document.body && field?.isConnected) field.focus();
  const target = document.activeElement ?? document.body;
  const goesOn = target.dispatchEvent(event('keydown', key, repeat));
  if (goesOn && key === 'Enter' && !repeat && target.matches('button,summary,a,input[type=checkbox],input[type=radio]')) target.click();
  document.activeElement.dispatchEvent(event('keyup', key));
  tellEditing();
}
let told = '';
let field; // The text field being filled in, also while the page around the TV has focus.
function tellEditing() {
  const el = document.activeElement;
  const editing = isText(el) && !el.readOnly;
  if (editing) field = el;
  const label = editing ? (el.closest('label')?.firstChild?.textContent || el.placeholder || el.getAttribute('aria-label') || 'Texte').trim() : '';
  if (field && !field.isConnected) field = undefined;
  const state = JSON.stringify({ editing, gone: !field, label, value: editing && el.type !== 'password' ? el.value : '', secret: editing && el.type === 'password' });
  if (state !== told) shell({ text: JSON.parse(told = state) });
}
new MutationObserver(() => { if (field && !field.isConnected) tellEditing(); }).observe(document, { childList: true, subtree: true });
for (const name of ['focusin', 'focusout', 'click', 'input']) document.addEventListener(name, () => setTimeout(tellEditing, 30));
addEventListener('message', (e) => {
  if (e.source !== parent || !e.data?.toTv) return;
  const m = e.data.toTv;
  if (m.key in CODES) press(m.key, !!m.repeat);
  if (m.sound) document.querySelectorAll('video').forEach((v) => (v.muted = false));
  if (typeof m.value === 'string') {
    if (!field?.isConnected) return;
    field.readOnly = false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, m.value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }
});


const start = () => {
  const s = document.createElement('script');
  s.src = 'app.js';
  s.onload = () => setTimeout(() => shell({ ready: true }), 600);
  document.head.append(s);
};
document.readyState === 'loading' ? addEventListener('DOMContentLoaded', start) : start();
}
