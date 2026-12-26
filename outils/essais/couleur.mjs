// La couleur d'accent choisie reste après une relance.
import {pret, wait} from './base.mjs';
await fetch('http://127.0.0.1:4801/ctl?lent=0&img=0&epg=0&mode=ok');
const p = await pret(+(process.env.CDP ?? 9347), 4711, 'demo'); const c = async (n, voulu) => { const v = await p.js(`getComputedStyle(document.documentElement).getPropertyValue('--tv-accent').trim()`); p.ok(v === voulu, `${n} : ${v}`); };
await c('départ', '#bd93f9'); await p.menu('settings'); await wait(800); await c('réglages', '#bd93f9');
await p.js(`[...document.querySelectorAll('button')].find(b=>/^Apparence/.test(b.textContent)).click()`); await wait(600);
await p.js(`document.querySelector('[data-focus="settings:accent:value"]').click()`); await wait(500);
(await p.js(`(()=>{const b=[...document.querySelectorAll('[data-tv-modal] button')];const x=b.find(e=>/Bleu/.test(e.textContent));x?.click();return b.map(e=>e.textContent).join('|')})()`)); await wait(500);
await p.js(`[...document.querySelectorAll('button')].find(b=>/Enregistrer/.test(b.textContent) && b.offsetWidth).click()`); await wait(900); await c('enregistré', '#78adff');
await p.js(`location.reload()`); await wait(4500); await c('relancé', '#78adff'); await p.menu('settings'); await wait(1200); await c('relancé, réglages', '#78adff'); p.bilan();
