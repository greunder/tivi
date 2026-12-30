// Pilote la page de l'app Android de l'émulateur, avec de vraies touches de télécommande.
import {execFileSync, execFile} from 'node:child_process'; import {writeFileSync} from 'node:fs';
export const wait = ms => new Promise(r => setTimeout(r, ms)); const N = process.env.APPAREIL ?? 'emulator-5580';
if (!N.startsWith('emulator-')) throw new Error('Essais sur émulateur seulement');
export const adb = (...a) => execFileSync('adb', ['-s', N, ...a], {timeout: 30000, maxBuffer: 5e7}).toString();
const K = {Left: 21, Up: 19, Right: 22, Down: 20, OK: 23, Back: 4, Menu: 82, Play: 85, Rew: 89, Fwd: 90, Home: 3};
export const ouvre = () => adb('shell', 'am', 'start', '-n', 'io.tivi.androidtv/.MainActivity');
export async function page(port = 9333) {
  let t; for (let i = 0; i < 60 && !t; i++) { try { const pid = adb('shell', 'pidof', 'io.tivi.androidtv').trim(); adb('forward', `tcp:${port}`, `localabstract:webview_devtools_remote_${pid}`); t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type === 'page'); } catch {} if (!t) await wait(300); }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, n) => { ws.onopen = r; ws.onerror = n; });
  let n = 0; const w = new Map(), errors = []; ws.onmessage = ({data}) => { const m = JSON.parse(data); if (m.id) { w.get(m.id)?.(m); w.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); };
  const send = (method, params = {}) => new Promise((r, non) => { const id = ++n, f = setTimeout(() => non(new Error('figé ' + (params.expression ?? method).slice(0, 100))), 20000); w.set(id, m => { clearTimeout(f); r(m); }); ws.send(JSON.stringify({id, method, params})); });
  await send('Runtime.enable');
  const js = async e => { const {result} = await send('Runtime.evaluate', {expression: e, awaitPromise: true, returnByValue: true}); if (result?.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description); return result?.result?.value; };
  let bon = 0, mal = 0;
  const p = {js, cdp: send, errors, close: () => ws.close(),
    async key(k, fois = 1, pause = 350) { for (let i = 0; i < fois; i++) { adb('shell', 'input', 'keyevent', String(K[k])); await wait(pause); } return p.focus(); },
    long: async k => { adb('shell', 'input', 'keyevent', '--longpress', String(K[k])); await wait(500); },
    focus: () => js(`(()=>{const e=document.activeElement;return e===document.body?'BODY':(e.dataset.focus||e.getAttribute('aria-label')||e.name||'')+' | '+e.textContent.trim().replace(/\\s+/g,' ').slice(0,46)})()`),
    async until(e, ms = 15000) { for (let i = 0; i < ms; i += 200) { if (await js(e)) return true; await wait(200); } throw new Error('attente : ' + e); },
    set: (name, v) => js(`(()=>{const e=document.querySelector('[name="${name}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`),
    go: f => js(`document.querySelector('[data-focus="${f}"]').focus()`),
    async add(user) { await p.set('name', 'Démo Salon'); await p.set('url', 'http://127.0.0.1:4801'); await p.set('username', user); await p.set('password', 'demo'); await p.js(`document.querySelector('form').requestSubmit()`); },
    shot: f => writeFileSync(f, execFileSync('adb', ['-s', N, 'exec-out', 'screencap', '-p'], {maxBuffer: 5e7, timeout: 30000})),
    ok(c, t) { c ? bon++ : mal++; console.log((c ? 'ok    ' : 'ÉCHEC ') + t); },
    bilan() { console.log(`${bon}/${bon + mal} — erreurs de page : ${errors.length}`, errors.slice(0, 3)); ws.close(); process.exit(mal ? 1 : 0); }};
  return p;
}
