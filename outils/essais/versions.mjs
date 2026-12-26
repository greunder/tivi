// VF et VOSTFR au-dessus du bouton de la piste sonore, dans un film qui a les deux.
import {pret, wait} from './base.mjs';
await fetch('http://127.0.0.1:4801/ctl?lent=0&img=0&epg=0&mode=ok&film=film.mp4');
const p = await pret(+(process.env.CDP ?? 9340), 4711, 'versions');
const img = n => process.env.CAPTURES ? p.shot(`${process.env.CAPTURES}/${n}.png`) : 0;
// comme sur la télé : l'app elle-même lit le fichier et connaît ses pistes
await p.js(`window.ReactNativeWebView={postMessage(){}};window.__vegaNative=true;0`);
// l'option est éteinte au départ
await p.menu('settings'); await p.go('settings:playback'); await p.key('OK'); await p.js(`document.querySelector('[data-focus="settings:versionPresets:value"]').click()`); await p.js(`document.querySelector('#settings-panel-playback button.primary').click()`); await wait(600);
const bulle = () => p.js(`[...document.querySelectorAll('.player-versions [role=radio]')].map(e=>e.textContent.trim()+(e.disabled?' (absente)':'')+(e.checked||e.getAttribute('aria-checked')==='true'?' *':'')).join(' | ')`);
const cle = () => p.js(`document.activeElement?.dataset.focus`);
const texte = () => p.js(`document.querySelector('.subtitle-lines')?.innerText.trim() ?? ''`);
const son = () => p.js(`document.querySelector('[data-focus=player-options]').getAttribute('aria-label')`);
const jusqua = async (f, voulu, ms = 6000) => { let v; for (let t = 0; t < ms; t += 200) { if ((v = await f()) === voulu) break; await wait(200); } return v; };
await p.menu('movies'); await p.key('OK'); await wait(1200); await p.key('OK');
await p.until(`document.querySelector('video')?.currentTime > 1`, 20000);
await p.key('Up'); await p.go('player-subtitles'); await wait(200);
p.ok(await bulle() === '', 'sur un autre bouton : pas de bulle');
await p.key('Left'); p.ok(await cle() === 'player-options' && await bulle() === '✓ VF * | VOSTFR', 'sur la piste sonore : ' + await bulle());
await img('versions-1');
await p.key('Up'); p.ok(await cle() === 'player-version:vf', 'Haut : sélection sur la version lue, ' + await cle());
await p.key('Left'); p.ok(await cle() === 'player-version:vf', 'Gauche s’arrête au bord');
await p.key('Right'); p.ok(await cle() === 'player-version:vostfr' && await bulle() === '✓ VF * | VOSTFR', 'Droite : VOSTFR, rien ne change sans OK');
const avant = await p.js(`document.querySelector('video').currentTime`);
await p.key('OK'); p.ok(await jusqua(bulle, 'VF | ✓ VOSTFR *') === 'VF | ✓ VOSTFR *', 'OK : ' + await bulle());
p.ok(/Anglais/.test(await son()), 'son original : ' + await son()); p.ok(await jusqua(texte, 'Sous-titre français') === 'Sous-titre français', 'sous-titres français affichés');
await img('versions-2'); await wait(1500);
const apres = await p.js(`document.querySelector('video').currentTime`); p.ok(apres > avant && apres < avant + 12, `le film continue au même endroit : ${avant.toFixed(1)} → ${apres.toFixed(1)} s`);
p.ok(await cle() === 'player-version:vostfr', 'la sélection reste sur VOSTFR');
await p.key('Left'); await p.key('OK'); p.ok(await jusqua(bulle, '✓ VF * | VOSTFR') === '✓ VF * | VOSTFR' && await jusqua(texte, '') === '' && /Français/.test(await son()), 'retour en VF : son français, sans sous-titres');
await p.key('Down'); p.ok(await cle() === 'player-options', 'Bas : retour au bouton'); await p.key('Up'); await p.key('Up'); p.ok(await cle() === 'player-toggle', 'Haut depuis la bulle : lecture, ' + await cle()); p.ok(await bulle() === '', 'bulle refermée');
await p.go('player-options'); await p.key('OK'); p.ok(await p.js(`!!document.querySelector('[data-tv-modal]')`), 'OK sur le bouton : les réglages complets');
p.bilan();
