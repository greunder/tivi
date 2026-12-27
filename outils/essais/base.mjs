import {pilote, wait} from './pilote.mjs'; export {wait};
export async function pret(port, web, compte = 'demo', avant = undefined) {
  const p = await pilote(port, `http://127.0.0.1:${web}/tv.html`, undefined, avant);
  await p.until(`document.querySelector('[name=url]')`, 40000); await wait(400);
  p.add = async (name, user) => { await p.set('name', name); await p.set('url', `http://127.0.0.1:${process.env.FOURNISSEUR ?? 4801}`); await p.set('username', user); await p.set('password', 'demo'); await p.js(`document.querySelector('form').requestSubmit()`); };
  await p.add('Démo Salon', compte); await p.until(`document.activeElement?.dataset.focus==='home:live'||document.querySelector('[data-focus=hero]')`); await wait(1500);
  // menu : Gauche jusqu'au menu, puis haut/bas jusqu'à la rubrique
  p.menu = async v => { for (let i = 0; i < 9 && !/^nav:/.test(await p.focus()); i++) await p.key('Left'); const l = await p.js(`[...document.querySelectorAll('aside [data-focus^="nav:"]')].map(e=>e.dataset.focus)`); const f = (await p.focus()).split(' ')[0]; const d = l.indexOf('nav:'+v) - l.indexOf(f); await p.key(d > 0 ? 'Down' : 'Up', Math.abs(d)); if (web === 4711) { await p.key('OK'); await wait(1300); return p.focus(); } return p.key('Right'); };
  let n = 0, bad = 0; p.ok = (c, t) => { n++; if (!c) bad++; console.log((c ? 'ok   ' : 'ÉCHEC') + ' ' + t); }; p.bilan = () => { console.log(`${n - bad}/${n} — erreurs de page : ${p.errors.length}`, p.errors.slice(0, 2)); p.close(); if (bad || p.errors.length) process.exitCode = 1; };
  return p;
}
