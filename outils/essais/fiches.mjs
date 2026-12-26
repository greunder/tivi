// De partout, une fiche s'ouvre sur son bouton de lecture, et Retour ramène au titre quitté. Puis les historiques.
import {pret, wait} from './base.mjs'; import {graine} from './graine.mjs';
const p = await pret(+(process.env.CDP ?? 9365), 4711); await fetch('http://127.0.0.1:4801/ctl?lent=0&img=0&epg=0&mode=ok&film=film.mp4');
const img = n => process.env.CAPTURES ? p.shot(`${process.env.CAPTURES}/${n}.png`) : 0;
const cle = () => p.js(`document.activeElement?.dataset.focus ?? document.activeElement?.tagName`);
const rangees = () => p.js(`[...document.querySelectorAll('.home-rows h2')].map(e => e.textContent)`);
const cartes = () => p.js(`[...document.querySelectorAll('.catalog-results [data-virtual-index]')].map(e => e.querySelector('strong').textContent + ' | ' + e.querySelector('.muted').textContent)`);
async function fiches(nom, liste, avant) {
  for (const n of [0, 1, 0]) {
    if (avant) await avant();
    const c = await p.js(`(e => { e?.focus(); return e?.dataset.focus })(document.querySelectorAll(${JSON.stringify(liste)})[${n}])`);
    if (!c) { p.ok(n > 0, `${nom} : pas de titre ${n}`); continue; }
    await p.key('OK'); await wait(400);
    if (await p.js(`!!document.querySelector('[data-tv-modal]')`)) { await p.js(`[...document.querySelectorAll('[data-tv-modal] button')].find(e => e.textContent === 'Détails').focus()`); await p.key('OK'); }
    await p.until(`document.querySelector('.detail-page')`); await wait(700);
    p.ok(await cle() === 'detail-play', `${nom}, titre ${n} : sélection sur ${await p.focus()}`);
    await p.key('Back'); await wait(700);
    p.ok(await cle() === c, `${nom}, titre ${n} : Retour au même titre ${await cle() === c ? '' : await p.focus()}`);
  }
}
const historique = async v => { await p.menu(v); await wait(700); await p.go('category:tivi:watched'); await p.key('OK'); await wait(500); };

// Rien de regardé : la catégorie est là, vide, et la rubrique s'ouvre comme avant.
await p.menu('movies'); await wait(700);
p.ok(await p.js(`document.querySelector('[data-tv-current-first] button').textContent === 'Historique' && document.querySelector('[data-tv-current-first] [aria-current=true]').dataset.focus === 'category:'`), 'Historique en premier, « Toutes les catégories » ouverte');
await p.go('category:tivi:watched'); await p.key('OK'); await wait(400);
p.ok(await p.js(`document.querySelector('.catalog-results .empty')?.textContent === "Aucun film regardé pour l'instant." && document.activeElement.dataset.focus === 'category:tivi:watched'`), 'Historique vide : un message, la sélection ne bouge pas');

await graine(p, {movies: 3, series: 2, live: 1});
await p.menu('home'); await wait(1200); await img('1-accueil');
p.ok(JSON.stringify(await rangees()) === JSON.stringify(['Reprendre un film', 'Reprendre une série', 'Chaînes récentes']), `accueil : ${await rangees()}`);
await fiches('accueil, film', '.home-rows section:nth-of-type(1) .resume-card');
await fiches('accueil, série', '.home-rows section:nth-of-type(2) .resume-card');
await p.menu('search'); await wait(500); await p.js(`document.querySelector('main input').focus()`); await p.key('OK'); await p.send('Input.insertText', {text: 'phare'}); await wait(2000);
await fiches('recherche, films', 'main section:nth-of-type(1) .poster-card');
await fiches('recherche, séries', 'main section:last-of-type .poster-card');
p.ok(await p.js(`document.querySelector('main input').value`) === 'phare', 'recherche conservée');
for (const v of ['movies', 'series']) {
  await p.menu(v); await wait(700); await fiches(v, '.catalog-results [data-virtual-index]');
  await p.js(`document.querySelectorAll('.catalog-results [data-virtual-index]')[1].focus()`); await p.key('Down', 12, 90);
  await historique(v); const l = await cartes(); await img(`2-${v}-historique`);
  p.ok(l.length === (v === 'movies' ? 3 : 2), `${v}, Historique : ${l.join(' / ')}`);
  p.ok(await p.js(`document.querySelector('main').scrollTop === 0 && document.activeElement.dataset.virtualIndex === '0'`), `${v}, Historique : tout en haut, premier titre choisi`);
  await fiches(`${v}, Historique`, '.catalog-results [data-virtual-index]');
  p.ok(JSON.stringify(await cartes()) === JSON.stringify(l), `${v}, Historique : même liste au retour`);
}
// Supprimé dans la page Historique, un titre disparaît partout.
await historique('movies'); const film = (await cartes())[0].split(' | ')[0];
await p.menu('history'); await wait(600);
await p.js(`[...document.querySelectorAll('.history-row')].find(e => e.querySelector('strong').textContent === ${JSON.stringify(film)}).querySelector('.history-remove').focus()`); await p.key('OK'); await wait(600);
await historique('movies'); p.ok((await cartes()).length === 2 && !(await cartes()).some(c => c.startsWith(film + ' |')), `« ${film} » supprimé : ${await cartes()}`);
await p.menu('home'); await wait(900); p.ok(!await p.js(`[...document.querySelectorAll('.resume-card strong')].some(e => e.textContent === ${JSON.stringify(film)})`), 'supprimé de « Reprendre un film » aussi');
p.bilan();
