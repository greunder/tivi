import {pret, wait} from './base.mjs';
const p = await pret(+(process.env.CDP ?? 9311), 4711);
// état d'une liste : défilement et premier élément entièrement visible
const etat = (racine, el) => p.js(`(()=>{const r=document.querySelector(${JSON.stringify(racine)}),b=r.getBoundingClientRect();const v=[...document.querySelectorAll(${JSON.stringify(el)})].filter(e=>e.dataset.virtualIndex!==undefined).map(e=>({i:+e.dataset.virtualIndex,t:Math.round(e.getBoundingClientRect().top),h:e.offsetHeight}));const z=v.find(x=>x.i===0),a=document.activeElement;return JSON.stringify({scroll:Math.round(r.scrollTop),premier:z?z.t:null,haut:Math.round(b.top),visible:!!z&&z.t>=b.top-1&&z.t+z.h<=innerHeight,choix:a.dataset.virtualIndex??a.dataset.focus})})()`).then(JSON.parse);
const L = ['main .channels', 'main .channels .channel'], F = ['.catalog-results', '.catalog-results [data-virtual-index]'];
const bien = (e, t) => p.ok(e.visible && e.choix === '0', t + ' ' + JSON.stringify(e));
await p.menu('live'); await wait(800);
const versCat = async () => { for (let i = 0; i < 4 && !/^live-category/.test(await p.focus()); i++) await p.key('Left'); };
const versCatF = async () => { for (let i = 0; i < 9 && !/^category:/.test(await p.focus()); i++) await p.key('Left'); };
console.log('== direct'); await versCat(); await p.key('Down'); await p.key('OK'); await wait(900); bien(await etat(...L), 'cat. 1');
await p.key('Down', 45, 60); await wait(300); console.log('   descendu', await etat(...L));
await versCat(); await p.key('Down'); await p.key('OK'); await wait(900); bien(await etat(...L), 'cat. 2 après défilement');
await p.key('Down', 30, 60); await versCat(); await p.key('Up'); await p.key('OK'); await wait(900); bien(await etat(...L), 'retour cat. 1 déjà visitée');
for (const v of ['movies', 'series']) { console.log('==', v); await p.menu(v); await wait(900); await versCatF(); await p.key('Down'); await p.key('OK'); await wait(1100); bien(await etat(...F), 'cat. 1');
  await p.key('Down', 14, 160); await wait(400); console.log('   descendu', await etat(...F));
  await versCatF(); console.log('   ', await p.focus()); await p.key('Down'); await p.key('OK'); await wait(1100); bien(await etat(...F), 'cat. 2 après défilement');
  await p.key('Down', 9, 160); await versCatF(); await p.key('Up'); await p.key('OK'); await wait(1100); bien(await etat(...F), 'retour cat. 1 déjà visitée');
  await p.key('Down', 9, 160); const a = await etat(...F); await p.key('OK'); await wait(1200); await p.key('Back'); await wait(1200); const b = await etat(...F); p.ok(a.choix === b.choix && Math.abs(a.scroll - b.scroll) < 60, 'Retour depuis une fiche : même endroit ' + JSON.stringify([a, b])); }
p.bilan();
