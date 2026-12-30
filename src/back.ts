/**
 * Vega OS closes the app on Back unless the app handles it, even when the web
 * view sends the same press to the page. The app therefore takes every press
 * and hands it to the page, which must see each one exactly once: whichever
 * copy arrives second within this time is dropped.
 */
const SAME_PRESS_MS = 400;

/** Watches the page's own Back presses; runs before the page's scripts. */
export const WATCH_BACK = `(function(){
if(window.__vegaBack)return;
var real=0,sent=0;
window.addEventListener('keydown',function(e){
if(e.keyCode!==27||e.__vegaSent)return;
if(!e.repeat&&Date.now()-sent<${SAME_PRESS_MS}){e.preventDefault();e.stopImmediatePropagation();return}
real=Date.now();
},true);
window.__vegaBack=function(){
if(Date.now()-real<${SAME_PRESS_MS})return;
sent=Date.now();
['keydown','keyup'].forEach(function(type){
var e=new KeyboardEvent(type,{key:'GoBack',bubbles:true,cancelable:true});
Object.defineProperty(e,'keyCode',{value:27});
Object.defineProperty(e,'which',{value:27});
e.__vegaSent=true;
(document.activeElement||document.body||window).dispatchEvent(e);
});
};
})();true;`;

/** ☰ while the page plays; the page drops the copy that comes second. */
export const SEND_MENU =
  "window.dispatchEvent(new Event('tivi-menu'));true;";

export const SEND_BACK = 'window.__vegaBack&&window.__vegaBack();true;';
