// Avant la lecture : le cartouche orange, la version classique, et les programmes 4K masqués à la demande.
import {pret, wait} from './base.mjs';
const ctl = q => fetch(`http://127.0.0.1:${process.env.FOURNISSEUR ?? 4801}/ctl?lent=0&img=0&epg=0&` + q);
await ctl('mode=ok&film=film.mp4');
const p = await pret(+(process.env.CDP ?? 9340), 4711);
const img = n => process.env.CAPTURES ? p.shot(`${process.env.CAPTURES}/${n}.png`) : 0;
await p.js(`window.ReactNativeWebView={postMessage(t){const m=JSON.parse(t);if(m.type==='play')setTimeout(()=>window.__vegaPlayer?.(m.id,{event:'error',time:0,duration:null}),400)}};window.__vegaNative=true;0`);
const attend = async (f, bon, ms) => { let v; for (let t = 0; t < ms; t += 150) { v = await f(); if (bon(v)) break; await wait(150); } return v; };
const cartouche = () => p.js(`document.querySelector('.title-warning')?.innerText.replace(/\\s+/g,' ') ?? ''`);
const titre = () => p.js(`document.querySelector('main h1, main h2')?.innerText ?? ''`);
const plein = () => p.js(`!!document.querySelector('.native-player.fullscreen:not([hidden])')`);
const trouve = async t => {
  await p.menu('search');
  await p.js(`(()=>{const e=document.querySelector('main input');const d=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');d.set.call(e,${JSON.stringify(t)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  await wait(1500); return p.js(`[...document.querySelectorAll('main button')].map(e=>e.innerText).filter(x=>x.includes(${JSON.stringify(t)})).map(x=>x.match(/\\((4K DV|FHD|4K)\\)/)?.[1]).sort().join()`);
};
const fiche = async (cherche, exact) => {
  await trouve(cherche);
  await p.js(`window.__premier=undefined;window.__fini?.disconnect();window.__fini=new MutationObserver(()=>{if(__premier===undefined&&document.querySelector('[data-focus="detail-play"]'))__premier=document.querySelector('.title-warning')?.innerText??''});__fini.observe(document.body,{childList:true,subtree:true});[...document.querySelectorAll('main button')].find(e=>e.innerText.includes(${JSON.stringify(exact)})).click()`);
  await p.until(`document.querySelector('[data-focus="detail-play"]')`, 15000); await wait(700);
  p.ok(await p.js(`(document.querySelector('.title-warning')?.innerText??'')===__premier`), `${exact} : la fiche s'affiche en une fois`);
};
// Contraste réel du texte et de son fond, hors transparence.
const contraste = s => p.js(`(()=>{const e=document.querySelector(${JSON.stringify(s)}),l=c=>{const [r,g,b]=c.match(/[\\d.]+/g).map(v=>(v/=255)<=.03928?v/12.92:((v+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b},c=getComputedStyle(e),fond=x=>/, 0\\)|transparent/.test(getComputedStyle(x).backgroundColor)&&x.parentElement?fond(x.parentElement):getComputedStyle(x).backgroundColor,a=l(c.color),b=l(fond(e));return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)})()`);

// 1. Un simple indice : « pourrait », et la version classique.
await fiche('Le Phare perdu', 'Le Phare perdu (1984) (4K DV)');
p.ok(/4K Dolby Vision pourrait ne pas être lue sur cette Fire TV.*Voir la version classique/.test(await cartouche()), await cartouche());
p.ok(/detail-play/.test(await p.focus()), 'la sélection reste sur Regarder : ' + await p.focus());
p.ok(await p.js(`!!document.querySelector('.title-warning svg')`), 'un signe en plus de la couleur'); p.ok(await contraste('.title-warning p') > 4.5 && await contraste('.title-warning') > 4.5, 'contraste du cartouche : ' + (await contraste('.title-warning p')).toFixed(1)); await img('a1-indice');
await p.key('Up'); p.ok(/detail-other/.test(await p.focus()), 'Haut mène au bouton : ' + await p.focus()); p.ok(await contraste('.title-warning button') > 4.5, 'contraste du bouton choisi'); await img('a2-bouton');
await p.key('OK'); await wait(1000); p.ok(/FHD/.test(await titre()) && !(await cartouche()) && !(await plein()), 'la fiche de la version classique : ' + await titre()); await img('a3-classique');
await p.key('Back'); await wait(800); p.ok(/4K DV/.test(await titre()), 'Retour revient à la fiche d’avant : ' + await titre());
// 2. Le fournisseur annonce une image ancienne, sans autre version ; un son DTS, que tivi ne lit pas ; et une 4K ordinaire.
await fiche('Le Silence perdu', 'Le Silence perdu (1999) (4K)'); p.ok(/MPEG-4 pourrait ne pas être lue /.test(await cartouche()) && !/Voir/.test(await cartouche()), await cartouche()); await img('a4-fournisseur');
await fiche('La Marée close', 'La Marée close (2015) (HD)'); p.ok(/son de cette version \(DTS\) pourrait ne pas être lu /.test(await cartouche()), await cartouche()); await img('a4-son');
await fiche('La Rivière muette', 'La Rivière muette (2001) (4K)'); p.ok(await cartouche() === '', 'une 4K sans indice n’est pas marquée');
// 3. Lue une fois : c'est certain, et le bouton de la lecture est rouge.
const lire = async (film, ms = 4500) => { await ctl('mode=ok&film=' + film); await p.go('detail-play'); await p.key('OK'); await p.until(`document.querySelector('video')?.currentTime > .5`, 20000); await wait(ms); };
const quitter = async () => { for (let i = 0; i < 4 && await plein(); i++) { await p.key('Back'); await wait(300); } await wait(400); };
await lire('mp2.mkv'); await quitter(); p.ok(/\(MP2\) ne peut pas être lu /.test(await cartouche()), await cartouche());
await fiche('Le Phare perdu', 'Le Phare perdu (1984) (4K DV)'); await lire('mp2.mkv', 1500);
await p.key('Up'); await p.go('player-toggle'); await wait(300);
p.ok(/Autres versions/.test(await p.js(`document.querySelector('[data-focus=player-other]')?.innerText ?? ''`)), 'bouton « Autres versions »');
const rouge = await p.js(`getComputedStyle(document.querySelector('[data-focus=player-other]')).backgroundColor`); p.ok(rouge === 'rgb(198, 40, 40)' && await contraste('[data-focus=player-other]') > 4.5 && await p.js(`!!document.querySelector('[data-focus=player-other] svg')`), `rouge, lisible, avec un signe : ${rouge} ${(await contraste('[data-focus=player-other]')).toFixed(1)}`); p.ok(await contraste('[data-focus=player-other] small') > 4.5, 'titre de l’autre version lisible sur le rouge : ' + (await contraste('[data-focus=player-other] small')).toFixed(1)); await img('a5-rouge');
const taille = () => p.js(`(()=>{const e=document.querySelector('.vod-controls .picture-size'),v=document.querySelector('video'),b=document.querySelector('.vod-seek'),r=e?.getBoundingClientRect(),h=document.querySelector('.player-about h1').getBoundingClientRect();return e?{texte:e.innerText,vrai:v.videoWidth+' × '+v.videoHeight,accent:getComputedStyle(e).color,theme:getComputedStyle(document.documentElement).getPropertyValue('--tv-accent').trim(),dessus:r.bottom<=b.getBoundingClientRect().top+30,droite:Math.abs(r.right-e.parentElement.getBoundingClientRect().right)<2,choix:e.matches('button,[tabindex]'),touche:h.right>r.left&&h.bottom>r.top}:null})()`);
const s = await taille(); const hex = c => '#' + c.match(/\d+/g).slice(0, 3).map(x => (+x).toString(16).padStart(2, '0')).join('');
p.ok(s?.texte === s?.vrai && /^\d+ × \d+$/.test(s.texte), 'définition réelle : ' + s?.texte); p.ok(hex(s.accent) === s.theme.toLowerCase() && s.droite && s.dessus && !s.choix && !s.touche, 'à droite au-dessus de la barre, couleur du thème ' + JSON.stringify(s));
await p.key('Down'); p.ok(/player-other/.test(await p.focus()) && await p.js(`getComputedStyle(document.activeElement).backgroundColor`) !== rouge && await contraste('[data-focus=player-other]') > 4.5, 'la sélection se voit dessus : ' + await p.focus()); await img('a6-rouge-choisi');
await quitter(); p.ok(/\(MP2\) ne peut pas être lu .*Voir la version classique/.test(await cartouche()), 'au retour : ' + await cartouche()); await img('a7-certain');
// 4. Une série : même saison, même épisode.
await ctl('mode=ok&film=film.mp4'); await fiche('Les Marées perdues', 'Les Marées perdues (2010) (4K DV)'); p.ok(/S0?1.*E0?1.*pourrait ne pas être lue.*Voir la version classique/.test(await cartouche()), 'série : ' + await cartouche()); await img('a8-serie');
await p.go('detail-other'); await p.key('OK'); await wait(1200); p.ok(/FHD/.test(await p.js(`document.querySelector('main').innerText`)) && /S1 · E1/.test(await p.js(`document.querySelector('main').innerText`)), 'la fiche du même épisode, en version classique'); await img('a9-episode');
// 4 bis. Oublier un programme depuis sa fiche.
await fiche('La Rivière muette', 'La Rivière muette (2001) (4K)'); p.ok(await p.js(`!!document.querySelector('[data-focus=detail-forget]')`), 'vu : « Supprimer de l’historique » est là');
await p.go('favorite'); await p.key('Right'); p.ok(/detail-forget/.test(await p.focus()), 'Droite depuis les favoris y mène : ' + await p.focus()); await img('c1-supprimer');
p.ok(await p.js(`(()=>{const r=[...document.querySelectorAll('.actions button')].map(e=>e.getBoundingClientRect());return r.every(x=>x.right<=innerWidth-20&&x.bottom<=innerHeight)&&new Set(r.map(x=>Math.round(x.top/20))).size<=2})()`), 'la rangée tient à l’écran avec le cartouche');
await p.key('OK'); await wait(500); p.ok(/^favorite/.test(await p.focus()) && /Supprimé de votre historique/.test(await p.js(`document.querySelector('.actions').innerText`)) && !(await p.js(`!!document.querySelector('[data-focus=detail-forget]')`)), 'supprimé : un message, la sélection sur les favoris : ' + await p.focus()); await img('c2-supprime');
await p.key('Right'); p.ok(/undo/.test(await p.focus()), 'Annuler est à droite'); await p.key('OK'); await wait(500); p.ok(await p.js(`!!document.querySelector('[data-focus=detail-forget]')`) && /Reprendre/.test(await p.js(`document.querySelector('[data-focus=detail-play]').innerText`)), 'Annuler remet la ligne et la reprise');
await p.go('detail-forget'); await p.key('OK'); await wait(400); await p.menu('history'); await wait(400); p.ok(!/Rivière/.test(await p.js(`document.querySelector('main').innerText`)), 'la page Historique est à jour');
await fiche('Le Silence perdu', 'Le Silence perdu (1999) (4K)'); p.ok(!(await p.js(`!!document.querySelector('[data-focus=detail-forget]')`)), 'jamais vu : pas de bouton');
// 5. Masquer les programmes 4K incompatibles.
const lecture = async () => { await p.menu('settings'); await p.go('settings:playback'); await p.key('OK'); await wait(400); };
const option = async () => { await p.js(`document.querySelector('[data-focus="settings:hideUnplayable:value"]').click()`); await p.js(`document.querySelector('#settings-panel-playback button.primary').click()`); await wait(700); };
const panneau = () => p.js(`document.querySelector('#settings-panel-playback').innerText`);
await lecture(); p.ok(!(await p.js(`document.querySelector('[data-focus="settings:hideUnplayable:value"]').checked`)), 'éteint par défaut'); p.ok(await trouve('Le Phare perdu') === '4K DV,FHD', 'éteint : tout est dans la recherche');
await lecture(); await option(); p.ok(/2 programmes masqués/.test(await panneau()), 'allumé : ' + (await panneau()).match(/\d+ programmes? masqués?/)?.[0]);
await p.js(`document.querySelector('[data-focus="settings:unplayable"]').scrollIntoView({block:'center'})`); await img('b1-option');
p.ok(await trouve('Le Phare perdu') === 'FHD', 'la version illisible est masquée, l’autre reste'); p.ok(await trouve('Le Silence perdu') === '4K', 'une 4K seulement douteuse reste');
await p.menu('history'); await wait(500); p.ok(/4K DV/.test(await p.js(`document.querySelector('main').innerText`)), 'l’historique garde tout'); await img('b2-historique');
await lecture(); await p.go('settings:unplayable'); await p.key('OK'); await wait(400); p.ok(await p.js(`document.querySelectorAll('[data-tv-modal] .tv-card-options button').length`) === 2, 'la liste des deux programmes'); await img('b3-liste');
await p.js(`[...document.querySelectorAll('[data-tv-modal] .tv-card-options button')].find(e=>/Phare/.test(e.innerText)).focus()`); await p.key('OK'); await wait(500); p.ok(/Toujours affiché/.test(await p.js(`document.activeElement.innerText`)), '« Afficher quand même », la sélection ne bouge pas'); await p.key('Back'); await wait(300);
p.ok(/1 programme masqué/.test(await panneau()), 'un seul masqué ensuite'); p.ok(await trouve('Le Phare perdu') === '4K DV,FHD', 'il est revenu dans la recherche'); p.ok(await trouve('La Rivière muette') === '', 'l’autre reste masqué');
await lecture(); await option(); p.ok(await trouve('La Rivière muette') === '4K', 'éteint : tout revient aussitôt');
// 6. Lu sans défaut : plus d'avertissement.
await fiche('La Rivière muette', 'La Rivière muette (2001) (4K)'); await lire('film.mp4', 5000); await quitter(); p.ok(await cartouche() === '', 'lu sans défaut : l’avertissement s’en va');
p.bilan();
