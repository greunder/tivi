// OK dans le menu de gauche : la sélection arrive sur le premier contenu de chaque rubrique, tout en haut.
import {pret, wait} from './base.mjs'; import {graine} from './graine.mjs';
const ctl = q => fetch('http://127.0.0.1:4801/ctl?' + q);
await ctl(`lent=0&img=0&epg=0&mode=ok&film=film.mp4${process.argv.length < 3 || process.argv.includes('vides') ? '&liste=3500' : ''}`);
const quoi = process.argv.slice(2), fait = x => !quoi.length || quoi.includes(x);
// Pour le compte « lent », les listes mettent 3,5 s à arriver.
const p = await pret(+(process.env.CDP ?? 9320), 4711, fait('vides') ? 'lent' : 'demo');
const ou = () => p.js(`(()=>{const e=document.activeElement,r=e.getBoundingClientRect(),m=document.querySelector('main');const l=e.closest('.channels,.home-rows');return JSON.stringify({f:e.dataset.focus??'',i:e.dataset.virtualIndex??'',ou:e.closest('aside')?'menu':e.closest('.catalog-categories,.category-pane')?'catégories':e.closest('.page-header')?'en-tête':e.closest('.catalog-results')?'titres':e.closest('.channels')?'chaînes':e.closest('.rail')?'rangée':e.closest('main')?'page':'?',haut:!m.scrollTop&&!(l&&l.scrollTop),vu:r.top>=0&&r.bottom<=innerHeight})})()`).then(JSON.parse);
// place le choix sur la rubrique dans le menu, sans l'ouvrir
const vise = async v => { for (let i = 0; i < 9 && !/^nav:/.test(await p.focus()); i++) await p.key('Left', 1, 330); await p.go('nav:' + v); };
const ouvre = async (v, ms = 1300) => { await vise(v); await p.key('OK'); await wait(ms); return ou(); };
const bien = (e, c, t) => p.ok(c && e.haut && e.vu && e.ou !== 'menu', t + ' ' + JSON.stringify(e));
// Relance l'app ; au bout d'un moment, la sélection ne doit plus bouger.
const relance = async () => { await p.send('Page.reload'); await wait(600); await p.until(`document.querySelector('.home-rows .rail [data-focus], .empty button')`, 20000); await wait(4000); return ou(); };
const premierAccueil = () => p.js(`document.querySelector('.home-rows .rail [data-focus]')?.dataset.focus`);
if (fait('vides')) {
console.log('== chargement lent');
await vise('movies'); await p.key('OK'); await wait(700); let e0 = await ou(); p.ok(e0.f === 'nav:movies', 'films : la sélection attend ' + JSON.stringify(e0)); await wait(4500); e0 = await ou(); bien(e0, e0.i === '0' && e0.ou === 'titres', 'films : puis se pose sur le premier');
await vise('series'); await p.key('OK'); await wait(400); await p.key('Down'); const f0 = await p.focus(); await wait(4500); p.ok(f0 === await p.focus() && /^nav:/.test(f0), 'séries : sélection déplacée entre-temps, laissée où elle est ' + f0);
await ctl('liste=0');
console.log('== pages vides');
{ let e = await relance(); bien(e, /^home:/.test(e.f), 'lancement, accueil vide'); e = await ouvre('home'); bien(e, /^home:/.test(e.f), 'accueil vide'); e = await ouvre('history'); bien(e, e.f === 'home:live', 'historique vide'); e = await ouvre('favorites'); bien(e, /^favorites:/.test(e.f), 'favoris vides'); }
for (const v of ['movies', 'series']) { await vise(v); await p.key('OK'); await wait(1300); for (let i = 0; i < 5 && (await ou()).ou !== 'catégories'; i++) await p.key('Left'); await p.go('category:tivi:watched'); await p.key('OK'); await wait(700); const e = await ou(); p.ok(e.f === 'category:tivi:watched', `${v} : « Historique » vide, choix sur la catégorie ` + JSON.stringify(e)); }
}
if (fait('listes') || fait('retours')) await graine(p, {live: 1, movies: 2, series: 1});
if (fait('listes')) {
console.log('== chaque rubrique');
const attendu = {live: e => e.ou === 'chaînes' && e.i === '0', movies: e => e.ou === 'titres' && e.i === '0', series: e => e.ou === 'titres' && e.i === '0', history: e => /^history:/.test(e.f), search: e => e.f === 'search-field', settings: e => /^playlist:/.test(e.f)};
for (const tour of [1, 2]) for (const [v, f] of Object.entries(attendu)) {
  const joue = await p.js(`document.querySelector('video')?.currentSrc`); const e = await ouvre(v); bien(e, f(e), `${v}, passage ${tour}`);
  if (v === 'history') p.ok(e.f === await p.js(`document.querySelector('.history-list [data-focus^="history:"]').dataset.focus`), '   dernier programme vu, pas « Vider »');
  if (v === 'live') p.ok(joue === await p.js(`document.querySelector('video')?.currentSrc`), '   aucune lecture lancée');
  await p.key('Down', 7, 160); }
{ const e = await ouvre('home'); bien(e, e.f === await premierAccueil(), 'accueil rempli'); }
for (const lent of [0, 0, 3500]) { await ctl('liste=' + lent); const e = await relance(); bien(e, e.f === await premierAccueil(), `lancement, accueil rempli${lent ? ', fournisseur lent' : ''}`); }
await ctl('liste=0');
}
if (fait('retours')) {
console.log('== catégories, Gauche, Retour');
for (const v of ['movies', 'series']) {
  await ouvre(v); await p.key('Down', 6, 160); let e = await ouvre(v); bien(e, e.i === '0', `${v} : OK de nouveau sur la même rubrique`);
  await p.key('Left'); e = await ou(); p.ok(e.ou === 'catégories', `${v} : Gauche mène aux catégories`); await p.key('Left'); e = await ou(); p.ok(e.f === 'nav:' + v, `${v} : puis au menu`); await p.key('Right'); await p.key('Left');
  for (const c of ['tivi:watched', '']) { for (let i = 0; i < 5 && (await ou()).ou !== 'catégories'; i++) await p.key('Left'); await p.go('category:' + c); await p.key('OK'); await wait(900); e = await ou(); bien(e, e.ou === 'titres' && e.i === '0', `${v} : catégorie « ${c || 'toutes'} »`); }
  await p.key('Right', 2); await p.key('Down', 3, 200); const a = await p.focus(); await p.key('OK'); await wait(1500); p.ok(/^detail-play/.test(await p.focus()), `${v} : fiche ouverte`); await p.key('Back'); await wait(1200); p.ok(a === await p.focus(), `${v} : Retour au titre quitté`);
}
}
p.bilan();
