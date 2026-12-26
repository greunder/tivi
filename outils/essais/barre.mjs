// Lecteur des films et épisodes : la barre de temps au réveil, OK pause, gauche et droite avancent sans OK, réglages en bas.
import {pret, wait} from './base.mjs';
const ctl = q => fetch('http://127.0.0.1:4801/ctl?' + q); await ctl('lent=0&img=0&epg=0&mode=ok&film=film.mp4');
const p = await pret(+(process.env.CDP ?? 9346), 4711, 'demo');
const img = n => process.env.CAPTURES ? p.shot(`${process.env.CAPTURES}/${n}.png`) : 0;
const cle = async () => (await p.focus()).split(' ')[0];
const V = `document.querySelector('video')`;
const t = () => p.js(`${V}.currentTime`), pause = () => p.js(`${V}.paused`), visible = () => p.js(`!!document.querySelector('.player-controls:not(.dormant)')`);
const sauts = () => p.js(`window.__sauts`), cache = async () => { for (let i = 0; i < 40 && await visible(); i++) await wait(250); };
const ouvre = async v => { await p.menu(v); await wait(900); await p.key('OK'); await p.until(`document.querySelector('[data-focus^=detail-play]')`, 9000); await wait(500); await p.js(`document.querySelector('[data-focus^=detail-play]').focus()`); await p.key('OK'); await p.until(`${V}?.currentTime > 0.6`, 20000); await p.js(`window.__sauts=0;window.__ecoute??=(${V}.addEventListener('seeking',()=>window.__sauts++),1);0`); };
const quitte = async () => { for (let i = 0; i < 6 && await p.js(`!!document.querySelector('.native-player.fullscreen')`); i++) await p.key('Back', 1, 700); };

for (const v of ['movies', 'series']) {
  const n = v === 'movies' ? 'film' : 'épisode'; await ouvre(v);
  p.ok(await p.js(`!document.querySelector('.vod-transport,[data-focus=player-pause],[data-focus=player-rewind],[data-focus=player-forward]')`), n + ' : aucun bouton au milieu');
  await cache(); p.ok(!await visible() && !await pause(), n + ' : les commandes disparaissent seules');
  await p.key('OK'); await wait(250); p.ok(await visible() && !await pause() && await cle() === 'player-toggle', n + ' : OK affiche, la lecture continue, choix sur la barre'); await img('barre-' + v);
  await p.key('OK'); await wait(300); p.ok(await pause(), n + ' : OK de nouveau, pause'); await wait(v === 'movies' ? 5600 : 300); p.ok(await visible(), n + ' : en pause, les commandes restent');
  let a = await t(), s = await sauts(); await p.key('Right'); await wait(150); const vise = await p.js(`document.querySelector('.vod-seek b').textContent`); if (v === 'movies') await img('barre-saut'); await wait(1500);
  let b = await t(); p.ok(Math.abs(b - a - 10) < 1.5 && await pause(), `${n} : en pause, droite avance sans OK (${a.toFixed(1)} → ${b.toFixed(1)}, « ${vise} »), toujours en pause`);
  await p.key('OK'); await wait(500); p.ok(!await pause(), n + ' : OK relance');
  await p.key('Left', 9, 150); await wait(1500); b = await t(); p.ok(b < 3.5, `${n} : retour au début, sans passer avant 0 (${b.toFixed(1)})`);
  a = await t(); s = await sauts(); const fois = 3; await p.key('Right', fois, 180); await wait(1500); b = await t(); p.ok(b - a > fois * 10 - 2 && b - a < fois * 10 + 4 && await sauts() - s === 1, `${n} : ${fois} appuis, un seul déplacement (${a.toFixed(1)} → ${b.toFixed(1)}, ${await sauts() - s})`);
  if (v === 'series') { p.ok(await cle() === 'player-toggle' && await p.js(`!!document.querySelector('.tv-up-next')`), 'épisode : la proposition du suivant ne prend pas le choix sur la barre'); await p.key('Up'); p.ok(await cle() === 'player-up-next', 'épisode : Haut l’atteint'); await p.key('Down'); }
  await p.key('Left', 6, 150); await wait(1200); // loin de la fin, où la proposition d'épisode suivant prend la sélection
  s = await sauts(); await p.key('Right'); await p.key('Down'); await wait(900); p.ok(await cle() === 'player-options' && await sauts() - s === 1, n + ' : Bas mène à la piste sonore, le saut choisi a lieu'); await img('barre-reglages-' + v);
  p.ok(await p.js(`(()=>{const b=document.querySelector('.vod-seek').getBoundingClientRect(),i=[...document.querySelectorAll('.player-icons button')].map(e=>e.getBoundingClientRect());return i.every(r=>r.top>=b.bottom-2&&r.bottom<=innerHeight&&r.right<=innerWidth)})()`), n + ' : les réglages sont sous la barre, entiers');
  await p.key('Up'); p.ok(await cle() === 'player-toggle', n + ' : Haut revient à la barre');
  await p.key('Back'); await wait(300); p.ok(!await visible() && await p.js(`!!document.querySelector('.native-player.fullscreen')`), n + ' : Retour masque ' + await p.js(`JSON.stringify({carte:!!document.querySelector('.tv-up-next'),t:${V}.currentTime|0,f:document.activeElement.dataset.focus})`));
  a = await t(); s = await sauts(); await p.key('Right'); await wait(1000); p.ok(await visible() && await sauts() === s, n + ' : commandes masquées, la première flèche affiche seulement');
  if (v === 'movies') {
    // coupure pendant un déplacement
    await p.key('Right', 2, 150); await ctl('mode=500&coupe=1'); await wait(1500); await ctl('mode=ok'); a = await t(); await p.until(`!${V}.paused&&${V}.readyState>2&&${V}.currentTime>${20}`, 25000); await wait(500); p.ok(await t() > 20 && await p.js(`!document.querySelector('[role=alert]')`), 'coupure pendant un saut : le film reprend à la bonne place (' + (await t()).toFixed(1) + ')');
    await p.js(`document.querySelector('.vod-seek').focus()`); await p.key('Right', 14, 120); await wait(1300); b = await t(); p.ok(b >= 54 && b < 60, 'vers la fin : s’arrête avant la fin ' + b.toFixed(1));
    await p.key('Left', 3, 150); await wait(1200); await p.js(`Object.defineProperty(${V},'duration',{configurable:true,get:()=>Infinity});${V}.dispatchEvent(new Event('seeking'));0`);
    a = await t(); s = await sauts(); await p.key('Right'); await wait(1000); p.ok(await sauts() > s && await t() > a + 5, `durée inconnue : droite avance (${a.toFixed(1)} → ${(await t()).toFixed(1)})`); await p.key('OK'); await wait(300); p.ok(await pause(), 'durée inconnue : OK met en pause'); await p.key('OK'); await p.js(`delete ${V}.duration;0`);
  } else {
    for (let i = 0; i < 8 && await cle() !== 'player-next'; i++) await p.key(i ? 'Right' : 'Down'); p.ok(await cle() === 'player-next' || await p.js(`!document.querySelector('[data-focus=player-next]')`), 'épisode : « Épisode suivant » dans la même rangée');
  }
  await quitte(); p.ok(await p.js(`!document.querySelector('.native-player.fullscreen')`), n + ' : Retour quitte');
}
p.bilan();
