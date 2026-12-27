import {spawn} from 'node:child_process'; import {mkdtempSync, writeFileSync} from 'node:fs'; import {tmpdir} from 'node:os';
export const wait = ms => new Promise(r => setTimeout(r, ms));
export async function pilote(port, url, view = [1920, 1080], avant = undefined) {
  const c = spawn(process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(tmpdir()+'/essai-')}`, '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--disable-audio-output', '--no-first-run', '--lang=fr', `--window-size=${view}`, 'about:blank'], {stdio: 'ignore'}); process.on('exit', () => c.kill());
  let t; for (let i = 0; i < 60 && !t; i++) { await wait(200); try { t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type === 'page'); } catch {} }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let n = 0; const w = new Map(), errors = [], oreilles = {}; ws.onmessage = ({data}) => { const m = JSON.parse(data); if (m.method) oreilles[m.method]?.(m.params); if (m.id) { w.get(m.id)?.(m); w.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); };
  const send = (method, params = {}) => new Promise(r => { w.set(++n, r); ws.send(JSON.stringify({id: n, method, params})); });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {width: view[0], height: view[1], deviceScaleFactor: 1, mobile: false});
  await avant?.({send, oreilles});
  await send('Page.navigate', {url});
  const js = async e => { const {result} = await send('Runtime.evaluate', {expression: e, awaitPromise: true, returnByValue: true}); if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description); return result.result.value; };
  const codes = {Left: ['ArrowLeft', 37], Up: ['ArrowUp', 38], Right: ['ArrowRight', 39], Down: ['ArrowDown', 40], OK: ['Enter', 13], Back: ['Escape', 27], Play: ['MediaPlayPause', 179]};
  const p = { ecoute: (m, f) => oreilles[m] = f, /* p.ecoute */ send, js, errors,
    down: (k, rep = false) => send('Input.dispatchKeyEvent', {type: 'rawKeyDown', key: codes[k][0], code: codes[k][0], windowsVirtualKeyCode: codes[k][1], autoRepeat: rep}).then(() => k === 'OK' && !rep ? send('Input.dispatchKeyEvent', {type: 'char', text: '\r', key: 'Enter', windowsVirtualKeyCode: 13}) : 0),
    up: k => send('Input.dispatchKeyEvent', {type: 'keyUp', key: codes[k][0], code: codes[k][0], windowsVirtualKeyCode: codes[k][1]}),
    async key(k, times = 1, pause = 340) { for (let i = 0; i < times; i++) { await p.down(k); await p.up(k); await wait(pause); } return p.focus(); },
    async hold(k, ms = 1500) { await p.down(k); for (let t = 0; t < ms; t += 60) { await wait(60); await p.down(k, true); } await p.up(k); await wait(350); return p.focus(); },
    focus: () => js(`(()=>{const e=document.activeElement;return e===document.body?'BODY':(e.dataset.focus||e.getAttribute('aria-label')||e.name||'')+' | '+e.textContent.trim().replace(/\\s+/g,' ').slice(0,46)})()`),
    cat: () => js(`document.querySelector('.catalog-layout [aria-current=true], nav[data-tv-current-first] [aria-current=true]')?.textContent.trim()`),
    async until(e, ms = 12000) { for (let t = 0; t < ms; t += 150) { if (await js(e)) return true; await wait(150); } throw new Error('attente : ' + e); },
    set: (name, v) => js(`(()=>{const e=document.querySelector('[name="${name}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`),
    go: f => js(`document.querySelector('[data-focus="${f}"]').focus()`),
    async shot(file) { const {result} = await send('Page.captureScreenshot', {format: 'png'}); writeFileSync(file, Buffer.from(result.data, 'base64')); },
    close: () => { ws.close(); c.kill(); } };
  return p;
}
