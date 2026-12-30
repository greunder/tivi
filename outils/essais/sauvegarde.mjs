// Une télé associée garde ses favoris et son historique sur la passerelle ; réinstallée, elle les retrouve.
import {spawn} from 'node:child_process'; import {mkdtempSync, readFileSync, rmSync} from 'node:fs'; import {tmpdir} from 'node:os'; import {join} from 'node:path'; import {fileURLToPath} from 'node:url';
import {pret, wait} from './base.mjs'; import {graine} from './graine.mjs';
const cdp = +(process.env.CDP ?? 9371), PORT = '4791', url = `http://127.0.0.1:${PORT}`;
const dossier = mkdtempSync(join(tmpdir(), 'sauvegarde-')), fichier = join(dossier, 'passerelle.json');
// La vraie passerelle, avec ses propres données et son propre port.
const passerelle = spawn('node', [fileURLToPath(new URL('../../passerelle/server.mjs', import.meta.url))], {env: {...process.env, PORT, TIVI_DATA: fichier, NO_OPEN: '1', TIVI_FENETRE: '/usr/bin/false'}, stdio: 'ignore'});
process.on('exit', () => { passerelle.kill(); rmSync(dossier, {recursive: true, force: true}); });
for (let i = 0; i < 50 && !(await fetch(url).then(() => true, () => false)); i++) await wait(100);
const api = async (nom, corps = {}) => (await fetch(`${url}/api/${nom}`, {method: 'POST', headers: {'content-type': 'application/json', 'x-key': JSON.parse(readFileSync(fichier, 'utf8')).key}, body: JSON.stringify(corps)})).json();
const reglage = async p => { await p.menu('settings'); await wait(600); await p.go('settings:companion'); await p.key('OK'); await wait(500); if (await p.js(`!!document.querySelector('[data-focus="companion:computer"]')`)) { await p.go('companion:computer'); await p.key('OK'); await wait(500); } };
async function associe(p) {
  await reglage(p);
  await p.js(`(e => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '${url}'); e.dispatchEvent(new Event('input', {bubbles: true})); })(document.querySelector('[data-focus="companion:address"]'))`);
  await p.go('companion:pair'); await p.key('OK');
  await p.until(`document.querySelector('.companion-page-code, .companion-code strong:last-child')`, 20000);
  const [demande] = (await api('state')).requests;
  await api('pair', {id: demande.id, accept: true});
  await p.until(`document.querySelector('[data-focus="companion:forget"]')`, 20000);
}
const texte = p => p.js(`[...document.querySelectorAll('.companion-settings')].at(-1).innerText`);
const compte = async p => { await p.menu('favorites'); await wait(900); const f = await p.js(`document.querySelectorAll('main [data-virtual-index], main .media-card').length`); await p.menu('movies'); await wait(600); await p.go('category:tivi:watched'); await p.key('OK'); await wait(500); return [f, await p.js(`[...document.querySelectorAll('.catalog-results [data-virtual-index] strong')].map(e => e.textContent).join()`)]; };

const avant = await pret(cdp, 4711);
await graine(avant, {movies: 1});
if (await avant.js(`!document.querySelector('[data-focus=favorite]')`)) { await avant.menu('movies'); await wait(600); await avant.js(`document.querySelectorAll('.catalog-results [data-virtual-index]')[1].focus()`); await avant.key('OK'); await wait(1500); }
await avant.go('favorite'); await avant.key('OK'); await wait(500); await avant.key('Back'); await wait(500);
const tenait = await compte(avant); avant.ok(tenait[0] > 0 && !!tenait[1], `au départ : ${tenait}`);
await associe(avant); await avant.until(`/aussi gardés sur l’ordinateur/.test([...document.querySelectorAll('.companion-settings')].at(-1).innerText)`, 15000);
avant.ok(true, 'la télé dit que l’ordinateur garde tout');
avant.ok(!/Les récupérer/.test(await texte(avant)), 'rien à récupérer sur une télé en règle');
avant.bilan();

// L'app est effacée : une télé toute neuve, avec le même abonnement saisi à la main.
const apres = await pret(cdp + 1, 4711);
const vide = await compte(apres); apres.ok(vide[0] === 0 && !vide[1], `réinstallée : ${JSON.stringify(vide)}`);
await associe(apres); await apres.until(`document.querySelector('[data-focus="companion:restore"]')`, 15000); await wait(400);
apres.ok(/Encore sur l’ordinateur, du \d+ .+\s: favoris 1, reprises 1\./.test(await texte(apres)), 'la télé propose ce que l’ordinateur garde');
if (process.env.CAPTURES) await apres.shot(`${process.env.CAPTURES}/s1-propose.png`);
for (let i = 0; i < 12 && !(await apres.focus()).startsWith('companion:restore'); i++) await apres.key('Up');
apres.ok((await apres.focus()).startsWith('companion:restore'), `le bouton s’atteint avec la télécommande : ${await apres.focus()}`);
await apres.go('companion:restore'); await apres.key('OK');
await apres.until(`/sont revenus/.test([...document.querySelectorAll('.companion-settings')].at(-1).innerText)`, 10000); await wait(300);
apres.ok(!(await apres.focus()).startsWith('BODY'), `la sélection reste visible : ${await apres.focus()}`);
if (process.env.CAPTURES) await apres.shot(`${process.env.CAPTURES}/s2-revenus.png`);
const rendu = await compte(apres); apres.ok(JSON.stringify(rendu) === JSON.stringify(tenait), `tout est revenu : ${rendu}`);
apres.bilan(); process.exit(process.exitCode ?? 0);
