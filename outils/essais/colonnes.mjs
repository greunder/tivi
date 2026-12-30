// Films et séries : deux colonnes indépendantes, grille régulière, Retour en haut, saisons et Favoris sans OK, choix de playlist.
import {pret, wait} from './base.mjs'; import {graine} from './graine.mjs';
await fetch('http://127.0.0.1:4801/ctl?lent=0&img=0&epg=0&mode=ok&film=film.mp4');
const p = await pret(+(process.env.CDP ?? 9321), 4711);
const j = async code => JSON.parse(await p.js(`JSON.stringify(${code})`));
// ESSAI_VUES=dossier : garde des images, avec les données inventées.
const photo = async nom => process.env.ESSAI_VUES && p.shot(`${process.env.ESSAI_VUES}/${nom}.png`);
const requetes = async () => (await fetch('http://127.0.0.1:4801/appels').then(r => r.json())).length;
await graine(p, {live: 1, movies: 2, series: 1});
const mesure = () => j(`(()=>{const g=document.querySelector('.catalog-results'),c=document.querySelector('.catalog-categories'),m=document.querySelector('main'),a=document.activeElement,r=a.getBoundingClientRect();const k=[...document.querySelectorAll('.catalog-results [data-virtual-index]')].map(e=>({top:e.offsetTop,height:e.offsetHeight}));const n=a.dataset.virtualIndex??a.closest('[data-virtual-index]')?.dataset.virtualIndex;return{i:n,f:a.dataset.focus,m:m.scrollTop,g:g?.scrollTop,c:c?.scrollTop,cy:Math.round(c?.getBoundingClientRect().top??0),h:[...new Set(k.map(x=>Math.round(x.height)))],par:k.filter(x=>Math.round(x.top)===Math.round(k[0].top)).length,vu:r.top>=0&&r.bottom<=innerHeight,large:document.documentElement.scrollWidth<=innerWidth}})()`);
for (const v of ['movies', 'series']) {
  console.log('==', v); await p.menu(v); await wait(700);
  let a = await mesure(); p.ok(a.par === 5 && a.h.length === 1 && a.large, '5 par ligne, même hauteur ' + JSON.stringify(a));
  await p.key('Down', 12, 170); await wait(300); let b = await mesure();
  p.ok(b.g > 500 && b.m === 0 && b.cy === a.cy && b.c === a.c && b.vu, 'les affiches défilent, les catégories ne bougent pas ' + JSON.stringify(b));
  for (let i = 0; i < 9 && !/^category:/.test(await p.focus()); i++) await p.key('Left');
  const g = (await mesure()).g; await p.key('Down', 12, 120); b = await mesure();
  p.ok(b.g === g && b.vu, 'les catégories défilent, les affiches ne bougent pas ' + JSON.stringify(b));
  await p.key('Right'); await p.key('Down', 3, 170); b = await mesure(); p.ok(+b.i > 0, 'plus bas ' + b.i);
  await photo(v); await p.key('Back'); await wait(700); b = await mesure(); p.ok(b.i === '0' && b.g === 0, 'Retour : premier titre du premier coup ' + JSON.stringify(b));
  await p.key('Back'); await wait(1000); p.ok(await p.js(`!!document.querySelector('.home-page')`), 'Retour encore : accueil');
}
console.log('== filtres'); await p.menu('movies'); await wait(500);
let f = await j(`[...document.querySelectorAll('.catalog-filters input,.catalog-filters button')].map(e=>({t:e.placeholder||e.innerText.trim(),coupe:e.scrollWidth>e.clientWidth+1||[...e.querySelectorAll('span')].some(s=>s.scrollWidth>s.clientWidth+1),d:Math.round(e.getBoundingClientRect().right)}))`);
p.ok(f.every(x => !x.coupe && x.d <= 1920), 'aucun filtre coupé ' + JSON.stringify(f));
p.ok(!/dates? d’ajout|update dates/i.test(await p.js(`document.querySelector('main').innerText`)), 'pas de phrase sur la date');
const noms = await j(`[...document.querySelectorAll('.catalog-categories button')].map(e=>e.innerText.trim())`);
p.ok(!noms.some(n => /^(FR|VOD|SRS)\b\s*[|┃-]/.test(n)), 'catégories sans préfixe ' + noms.slice(0, 6).join(' / '));
console.log('== saisons'); await p.menu('series'); await wait(500); await p.key('OK'); await wait(1800);
const saisons = await j(`[...document.querySelectorAll('[data-focus^="season:"]')].map(e=>e.dataset.focus)`);
if (saisons.length > 1) {
  await p.go(saisons[0]); await wait(600); const n0 = await requetes(); await p.key('Right', 1, 90);
  p.ok(await p.js(`document.querySelector('[data-focus="${saisons[0]}"]').getAttribute('aria-pressed')`) === 'true', 'au passage : rien ne change');
  await wait(1100); await photo('saisons'); const s = await j(`(()=>{const a=document.activeElement,e=document.querySelector('.episode').getBoundingClientRect();return{f:a.dataset.focus,on:a.getAttribute('aria-pressed'),vu:e.top>=0&&e.bottom<=innerHeight}})()`);
  p.ok(s.f === saisons[1] && s.on === 'true' && s.vu, 'saison ouverte sans OK, épisodes visibles ' + JSON.stringify(s)); p.ok(await requetes() - n0 <= 1, 'une demande au plus');
} else p.ok(false, 'pas de saisons');
await p.key('Back'); await wait(900);
console.log('== Favoris'); for (const v of ['movies', 'series']) { await p.menu(v); await wait(600); await p.key('OK'); await wait(1600); await p.go('favorite'); await p.key('OK'); await wait(400); await p.key('Back'); await wait(700); }
await p.menu('favorites'); await wait(500);
const on = await j(`[...document.querySelectorAll('.favorite-types [data-focus]')].map(e=>e.dataset.focus)`);
await p.go(on[0]); await wait(500); await p.key('Right'); await wait(600); await photo('favoris');
p.ok(await p.js(`document.activeElement.dataset.focus==='${on[1]}'&&document.activeElement.getAttribute('aria-pressed')==='true'`), 'onglet ouvert sans OK ' + await p.focus() + ' ' + await p.js(`[...document.querySelectorAll('.favorite-types [data-focus]')].map(e=>e.getAttribute('aria-pressed')).join()`));
p.bilan();
