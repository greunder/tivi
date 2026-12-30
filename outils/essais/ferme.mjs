// Un serveur qui interdit la lecture à la page : le relais de l'app (natif/film, compilé ici) lui passe le film, et le son
// Dolby est converti. Avec BLOCS=1, l'app n'a pas ce relais : elle lit le film par blocs, en dernier secours.
// Le fichier d'essai est un MP4 en H.265 avec un son E-AC-3 5.1, comme beaucoup de films HD.
import {execFileSync, spawn} from 'node:child_process';
import http from 'node:http';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {pret, wait} from './base.mjs';
const recus = {demandes: 0, octets: 0, plusGros: 0, natif: 0};
// Le vrai relais de l'app (src/relay.ts), avec les requêtes de Node à la place de celles de React Native.
const racine = fileURLToPath(new URL('../../', import.meta.url)), relais = racine + 'build/essais/relais.mjs';
execFileSync(racine + 'web/remux/node_modules/.bin/esbuild', [racine + 'src/relay.ts', '--bundle', '--format=esm', '--platform=node', '--outfile=' + relais, '--log-level=error']);
const {createRelay} = await import(relais);
globalThis.XMLHttpRequest = class {
  entetes = {}; readyState = 0; status = 0; _response = '';
  open(methode, url) { this.options = {methode, url}; }
  setRequestHeader(nom, valeur) { this.entetes[nom] = valeur; }
  getAllResponseHeaders() { return Object.entries(this.recu?.headers ?? {}).map(([n, v]) => `${n}: ${v}`).join('\r\n'); }
  send(corps) {
    const q = this.q = http.request(this.options.url, {method: this.options.methode, headers: this.entetes}, r => {
      this.recu = r; this.status = r.statusCode; this.readyState = 2; this.onreadystatechange?.();
      const morceaux = []; r.on('data', d => morceaux.push(d)); r.on('error', () => {});
      r.on('end', () => { if (this.fini) return; const tout = Buffer.concat(morceaux); this._response = tout.toString(this.responseType === 'arraybuffer' ? 'base64' : 'utf8'); this.responseText = this._response;
        if (this.entetes.range || this.entetes.Range) { recus.demandes++; recus.octets += tout.length; recus.plusGros = Math.max(recus.plusGros, tout.length); } this.onload(); });
    });
    q.on('error', () => this.fini || this.onerror()); q.end(corps);
  }
  abort() { this.fini = true; this.q?.destroy(); }
};
const blocs = !!(process.env.BLOCS || process.argv[2] === 'blocs'), natif = racine + 'natif/film/', hote = racine + 'build/essais/film';
let demander = async () => '', adresse = '';
if (!blocs) {
  execFileSync('c++', ['-std=c++17', '-O1', '-pthread', natif + 'test/hote.cpp', natif + 'kepler/Film.cpp', '-o', hote]);
  const c = spawn(hote, {stdio: ['pipe', 'pipe', 'inherit']}); process.on('exit', () => c.kill());
  const lignes = createInterface({input: c.stdout})[Symbol.asyncIterator](); let tour = Promise.resolve();
  demander = t => tour = tour.then(async () => { c.stdin.write(t + '\n'); return (await lignes.next()).value; });
}
const film = {open: () => adresse, close: () => void demander('close'), status: () => '{}'};
const coque = async ({send, oreilles}) => {
  await send('Runtime.addBinding', {name: '__coque'});
  await send('Page.addScriptToEvaluateOnNewDocument', {source: `{let f=window.fetch.bind(window),n=0;/* pas le relais de l'aperçu : la vraie règle du navigateur */Object.defineProperty(window,'fetch',{configurable:true,get:()=>f,set:v=>{if(n++)f=v}})}{const coque={postMessage:t=>__coque(t)};Object.defineProperty(window,'ReactNativeWebView',{get:()=>coque,set(){}})}window.__vegaNative=true;`});
  const page = createRelay(expression => void send('Runtime.evaluate', {expression}), {exit() {}, play() { recus.natif++; }, command() {}, gateway() {}, film});
  oreilles['Runtime.bindingCalled'] = async ({payload}) => {
    // Dans l'app la réponse est immédiate ; ici le relais est un autre programme.
    const m = JSON.parse(payload); if (m.type === 'film') adresse = await demander('open ' + m.url);
    page.receive(payload);
  };
};
const p = await pret(+(process.env.CDP ?? 9340), 4711, 'ferme', coque);
const video = e => p.js(`document.querySelector('video')?.${e}`);
await p.menu('search');
await p.js(`(()=>{const e=document.querySelector('main input');const d=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');d.set.call(e,'La Marée close');e.dispatchEvent(new Event('input',{bubbles:true}))})()`);
await p.until(`[...document.querySelectorAll('main button')].some(e=>e.innerText.includes('La Marée close'))`, 15000);
await p.js(`[...document.querySelectorAll('main button')].find(e=>e.innerText.includes('La Marée close')).click()`);
await p.until(`document.querySelector('[data-focus="detail-play"]')`, 15000); await wait(400);
const debut = Date.now(); await p.go('detail-play'); await p.key('OK');
await p.until(`document.querySelector('video')?.currentTime > .5`, 20000); const attente = (Date.now() - debut) / 1000;
p.ok(attente < 6, `le film commence en ${attente.toFixed(1)} s`);
await wait(3000); const t1 = await video('currentTime'), s1 = await video('webkitAudioDecodedByteCount');
p.ok(s1 > 0, `le son Dolby est décodé : ${s1} octets`); p.ok(await video('videoWidth') > 0, 'l’image H.265 est là'); await wait(2000);
p.ok(await video('currentTime') > t1 + 1.5 && await video('webkitAudioDecodedByteCount') > s1, 'image et son avancent ensemble');
p.ok(await p.js(`!document.querySelector('.player-notice')?.innerText`), 'aucun avertissement de son');
p.ok(recus.natif === 0, 'le lecteur de secours n’a pas servi'); if (blocs) p.ok(recus.plusGros <= 3 * 1024 * 1024 && recus.demandes > 0, `${recus.demandes} blocs, le plus gros ${(recus.plusGros / 1048576).toFixed(1)} Mo`);
else { const e = JSON.parse(await demander('status')); p.ok(recus.demandes === 0 && e.bytes > 0, `aucun bloc par l’app, ${(e.bytes / 1048576).toFixed(1)} Mo par le relais`); }
// Une seule connexion à la fois : l'abonnement peut n'en autoriser qu'une.
const enMemeTemps = () => fetch(`http://127.0.0.1:${process.env.FOURNISSEUR ?? 4801}/journal`).then(r => r.json()).then(j => j.max);
if (process.env.LONG) { const n = recus.octets + (blocs ? 0 : JSON.parse(await demander('status')).bytes), t = Date.now(), v = await video('currentTime'); await wait(15000);
  console.log(`film long : ${((recus.octets + (blocs ? 0 : JSON.parse(await demander('status')).bytes) - n) * 8 / (Date.now() - t) / 1000).toFixed(0)} Mb/s, lu ${(await video('currentTime') - v).toFixed(1)} s en 15 s, tampon ${await p.js(`(()=>{const v=document.querySelector('video');return (v.buffered.end(v.buffered.length-1)-v.currentTime).toFixed(1)})()`)} s`);
  for (const t of [300, 120, 500, 30]) { await p.js(`document.querySelector('video').currentTime = ${t}`); await wait(400); } await p.until(`document.querySelector('video').currentTime > 31`, 12000); }
// Un saut loin dans le film.
await p.js(`document.querySelector('video').currentTime = 45`); await p.until(`document.querySelector('video').currentTime > 45.8`, 12000); p.ok(true, 'un saut à 45 s repart');
p.ok(await video('webkitAudioDecodedByteCount') > s1, 'le son suit après le saut');
p.ok(await enMemeTemps() === 1, `connexions en même temps : ${await enMemeTemps()}`);
if (!blocs) { await p.key('Back'); await wait(1200); const e = JSON.parse(await demander('status')); p.ok(e.open === 0, 'quitter le film ferme la connexion'); }
p.bilan();
process.exit();
