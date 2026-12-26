// Tivi en anglais : la langue change sur place, plus aucun texte français, et la bulle ne propose que VOSTFR.
import {pret, wait} from './base.mjs';
await fetch('http://127.0.0.1:4801/ctl?lent=0&img=0&epg=0&mode=ok&film=film.mp4');
const p = await pret(+(process.env.CDP ?? 9345), 4711, 'versions');
const img = n => process.env.CAPTURES ? p.shot(`${process.env.CAPTURES}/${n}.png`) : 0;
const bulle = () => p.js(`[...document.querySelectorAll('.player-versions [role=radio]')].map(e=>e.textContent.trim()).join(' | ')`);
// Tous les textes visibles, sans ceux du fournisseur (« Démo … », titres, chaînes) ni ceux marqués translate="no".
const textes = () => p.js(`(()=>{const l=[];const w=document.createTreeWalker(document.body,4);for(let n;n=w.nextNode();){const e=n.parentElement;const t=n.data.trim();if(t&&e.offsetParent&&!e.closest('[translate=no],script,style'))l.push(t)}for(const e of document.querySelectorAll('[aria-label],[placeholder]'))for(const a of ['aria-label','placeholder'])if(e.offsetParent&&!e.closest('[translate=no]')&&e.getAttribute(a))l.push(e.getAttribute(a));return [...new Set(l)]})()`);
const FR = /[àâçèêëîïôùûœ]|\b(le|la|les|des|une|vos|votre|cette|avec|pour|sur|dans|séries?|chaînes?|réglages?|lecture|langue|accueil|aucun|ajouter|supprimer|retirer|heures?|aujourd|hier|janvier|décembre|déc|lun|mar|mer|jeu|ven|sam|dim)\b/i;
const NOMS = /Démo|démo|^(FILM|Film|EPISODE)$|Français|Español|inventé|^(Série )?(Le |La |Les |Un |L’|Minuit)/;
const propre = async nom => { const l = (await textes()).filter(t => FR.test(t.replace(/^Remove from history · .*/, '')) && !NOMS.test(t)); p.ok(!l.length, `${nom} : ${l.length ? 'reste en français ' + JSON.stringify(l.slice(0, 8)) : 'rien en français'}`); };
const film = async () => { await p.menu('movies'); await p.key('OK'); await wait(1200); await p.js(`document.querySelector('[data-focus^=detail-play]').focus()`); await p.key('OK'); await p.until(`document.querySelector('video')?.currentTime > 1`, 20000); await p.key('Up'); await p.go('player-options'); await wait(300); };
const quitte = async () => { for (let i = 0; i < 6 && await p.js(`!!document.querySelector('.native-player:not(.preview) .player-controls')`); i++) await p.key('Back', 1, 700); };
const regle = async (page, champ, geste) => { await p.menu('settings'); await p.go('settings:' + page); await p.key('OK'); await wait(400); await geste(); await p.js(`document.querySelector('#settings-panel-${page} button.primary').click()`); await wait(600); };

await p.js(`window.ReactNativeWebView={postMessage(){}};window.__vegaNative=true;0`);
await film(); p.ok(await bulle() === '', 'option éteinte au départ : pas de bulle');
await p.key('Up'); p.ok(await p.js(`document.activeElement.dataset.focus`) === 'player-toggle', 'option éteinte : Haut va à la barre de temps'); await quitte();
await regle('playback', '', () => p.js(`document.querySelector('[data-focus="settings:versionPresets:value"]').click()`)); await img('reglage-versions');
await film(); p.ok(await bulle() === '✓ VF | VOSTFR', 'option allumée, en français : ' + await bulle()); await quitte();
await p.menu('settings'); await p.go('settings:language'); await p.key('OK'); await wait(400); p.ok(await p.js(`document.querySelector('#settings-panel-language h2').textContent`) === 'Langue', 'réglage Langue'); await img('langue-fr');
await p.go('settings:language:value'); await p.key('OK'); await wait(300);
await p.js(`[...document.querySelectorAll('[role=option],[data-tv-modal] button')].find(e=>e.textContent.includes('English')).click()`); await wait(300);
await p.js(`document.querySelector('#settings-panel-language button.primary').focus()`); await p.key('OK'); await wait(700);
p.ok(await p.js(`document.querySelector('#settings-panel-language h2').textContent+document.documentElement.lang`) === 'Languageen', 'la page passe en anglais tout de suite');
p.ok(await p.js(`document.activeElement.closest('#settings-panel-language')!==null`), 'la sélection ne bouge pas'); await img('langue-en');
for (const id of await p.js(`[...document.querySelectorAll('.settings-categories [data-focus]')].map(e=>e.dataset.focus.slice(9))`)) { await p.go('settings:' + id); await p.key('OK'); await wait(350); await propre('réglages, ' + id); if (id === 'about') await img('a-propos-en'); }
for (const v of ['home', 'live', 'movies', 'series', 'favorites', 'history', 'search']) { await p.menu(v); await wait(500); await propre(v); await img('en-' + v); }
await film(); p.ok(await bulle() === 'VOSTFR', 'en anglais : ' + await bulle()); await propre('lecteur'); await img('en-lecteur');
await p.key('OK'); await wait(400); await propre('réglages du son'); await p.key('Back');  await quitte();
await p.menu('home'); await wait(800); await propre('accueil rempli');
await p.send('Page.reload'); await p.until(`document.querySelector('.home-rows .rail')`, 20000); await wait(1200); await propre('après redémarrage');
p.bilan();
