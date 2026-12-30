// Toutes les façons, pour une lecture, de mal se passer. Jamais de bandeau, de bouton au milieu
// ni de panneau : l'écran montre le film, un rond d'attente, ou la fiche avec une phrase.
import {pret, wait} from './base.mjs';
const ctl = q => fetch('http://127.0.0.1:4801/ctl?lent=0&img=0&epg=0&' + q);
await ctl('mode=ok&film=film.mp4');
const p = await pret(+(process.env.CDP ?? 9340), 4711);
const img = n => process.env.CAPTURES ? p.shot(`${process.env.CAPTURES}/${n}.png`) : 0;
// L'app de la télé a un lecteur de secours : ici il refuse tout, comme pour un format inconnu.
await p.js(`window.__joue=[];window.ReactNativeWebView={postMessage(t){const m=JSON.parse(t);if(m.type==='play'){__joue.push(m);setTimeout(()=>window.__vegaPlayer?.(m.id,{event:'error',time:0,duration:null}),400)}}};window.__vegaNative=true;0`);
// Regardé dix fois par seconde, pendant tout l'essai : aucun écran d’erreur ne doit apparaître.
await p.js(`window.__vus=new Set();setInterval(()=>{const l=document.querySelector('.native-player.fullscreen:not([hidden])');if(!l)return;const vu=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&s.visibility!=='hidden'&&!e.closest('.dormant')};
for(const e of l.querySelectorAll('[role=alert],.error'))if(vu(e))__vus.add('bandeau : '+e.innerText.slice(0,60));
for(const e of l.querySelectorAll('button')){const r=e.getBoundingClientRect(),x=(r.left+r.right)/2/innerWidth,y=(r.top+r.bottom)/2/innerHeight;if(vu(e)&&x>.3&&x<.7&&y>.25&&y<.72)__vus.add('bouton au milieu : '+(e.dataset.focus||e.innerText));if(/Relancer|Réessayer|Retry/.test(e.innerText)&&vu(e))__vus.add('relance : '+e.innerText)}},100);0`);
const propre = async nom => p.ok((await p.js(`[...__vus].join(' | ')`)) === '', `${nom} : ni bandeau ni bouton au milieu ${await p.js(`[...__vus].join(' | ')`)}`);
const plein = () => p.js(`!!document.querySelector('.native-player.fullscreen:not([hidden])')`);
const phrase = () => p.js(`document.querySelector('.refusal-note')?.innerText ?? ''`);
const cartouche = () => p.js(`document.querySelector('.title-warning p')?.innerText ?? ''`);
const avis = () => p.js(`document.querySelector('.player-notice')?.innerText ?? ''`);
const attend = async (f, bon, ms) => { let v; for (let t = 0; t < ms; t += 200) { v = await f(); if (bon(v)) break; await wait(200); } return v; };
const fiche = async titre => {
  await p.menu('search'); await wait(300);
  await p.js(`(()=>{const e=document.querySelector('main input');const d=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');d.set.call(e,${JSON.stringify(titre)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  await p.until(`[...document.querySelectorAll('main button')].some(e=>e.innerText.includes(${JSON.stringify(titre)}))`, 15000);
  await p.js(`[...document.querySelectorAll('main button')].find(e=>e.innerText.includes(${JSON.stringify(titre)})).click()`);
  await p.until(`document.querySelector('[data-focus="detail-play"]')`, 15000); await wait(500);
};
const lire = async () => { await p.go('detail-play'); await p.key('OK'); await attend(plein, Boolean, 5000); };
const quitter = async () => { for (let i = 0; i < 3 && await plein(); i++) { await p.key('Back'); await wait(300); } };

// 1. Image illisible : retour à la fiche, le vrai motif, l'autre version proposée et rien de lancé seul.
await ctl('mode=ok&film=image.mkv'); await fiche('Le Phare perdu (1984) (4K DV)'); await lire(); await img('1-attente');
p.ok(/Cette version 4K Dolby Vision ne peut pas être lue sur cette Fire TV/.test(await attend(cartouche, x => /ne peut/.test(x), 25000)), 'image illisible : ' + await cartouche());
p.ok(!(await plein()), 'image illisible : la fiche est affichée');
p.ok(/Voir la version classique/.test(await p.js(`document.querySelector('[data-focus="detail-other"]')?.innerText ?? ''`)), 'autre version proposée');
p.ok(await p.focus().then(f => /detail-play/.test(f)), 'la sélection est sur la fiche : ' + await p.focus());
const joue = await p.js(`__joue.length`); await wait(4000); p.ok(await p.js(`__joue.length`) === joue && !(await plein()), 'plus aucun essai ensuite');
p.ok(joue === 1, 'le lecteur de secours a été essayé une fois : ' + joue); await img('1-fiche'); await propre('image illisible');
await ctl('mode=ok&film=film.mp4'); await p.go('detail-other'); await p.key('OK'); await wait(1200); p.ok(!(await plein()) && /FHD/.test(await p.js(`document.querySelector('main').innerText`)) && !(await cartouche()), 'OK ouvre la fiche de l’autre version, sans rien lancer'); await lire();
p.ok(await attend(() => p.js(`document.querySelector('video').currentTime > 1`), Boolean, 15000), 'l’autre version se lit : ' + await p.js(`document.querySelector('.native-player h1')?.innerText + ' ' + document.querySelector('video').currentTime + ' ' + (document.querySelector('.refusal-note')?.innerText ?? '')`)); p.ok(!/Reprendre/.test(await p.js(`document.querySelector('[data-focus="detail-play"]')?.innerText ?? ''`)), 'rien à reprendre pour un film refusé'); await quitter();

// 2. Fichier abîmé, fournisseur en erreur ou muet : retour à la fiche, avec une autre phrase.
for (const [nom, q, bon, ms] of [['fichier abîmé', 'mode=ok&film=abime.mkv', /n’a pas pu/, 30000], ['fournisseur en erreur', 'mode=500', /fournisseur ne répond pas|n’a pas pu/, 90000]]) {
  await ctl(q); await fiche('La Rivière muette (2001) (4K)'); await lire();
  p.ok(bon.test(await attend(phrase, Boolean, ms)), `${nom} : ${await phrase()}`); p.ok(!(await plein()), `${nom} : la fiche est affichée`); p.ok(!(await cartouche()), `${nom} : jamais dit illisible pour autant`);
  p.ok(!(await p.js(`!!document.querySelector('[data-focus="detail-other"]')`)), `${nom} : aucune autre version inventée`);
  await img('2-' + nom.split(' ')[1]); await propre(nom);
}
// 3. DTS et TrueHD : non pris en charge. L'image continue, c'est dit, la piste est grisée et la fiche s'en souvient.
const entendu = () => p.js(`document.querySelector('video').webkitAudioDecodedByteCount`);
const pistes = async () => { await p.go('player-toggle'); await p.go('player-options'); await p.key('OK'); await wait(400); const t = await p.js(`[...document.querySelectorAll('[data-tv-modal] button:disabled')].map(e=>e.innerText).join()`); await p.key('Back'); return t; };
for (const [film, nom, titre] of [['dts.mkv', 'DTS', 'La Marée close (2015) (HD)'], ['truehd.mkv', 'Dolby TrueHD', 'Le Silence perdu (1999) (4K)']]) {
  await ctl('mode=ok&film=' + film); await fiche(titre); await lire();
  const dit = await attend(avis, Boolean, 15000); p.ok(dit.includes(`en ${nom}, que tivi ne peut pas lire`), `${film} : ${dit}`); await img('3-' + film.split('.')[0]);
  const t0 = await p.js(`document.querySelector('video').currentTime`); await wait(1500); p.ok(await p.js(`document.querySelector('video').currentTime`) > t0 + 0.8, `${film} : l'image avance`);
  const grises = await pistes(); p.ok(grises.includes(`${nom} · non pris en charge`), `${film} : piste grisée ${grises}`);
  await quitter(); await wait(400); p.ok((await cartouche()).includes(`(${nom}) ne peut pas être lu`), `${film} : ${await cartouche()}`); await propre(film);
}
// Une autre piste lisible est prise : même langue d'abord, sinon une autre, et c'est dit. Le son Dolby est lu.
for (const [film, phrase] of [['double-dts.mkv', undefined], ['melange-dts.mkv', /Français est en DTS.*Lecture en Anglais/i]]) {
  await ctl('mode=ok&film=' + film); await fiche('Le Vallon sourd (2018) (HD)'); await lire(); if (phrase) p.ok(phrase.test(await attend(avis, Boolean, 15000)), `${film} : ${await avis()}`);
  await p.until(`document.querySelector('video')?.currentTime > 1`, 20000); const avant = await entendu(); await wait(1500); p.ok(avant > 0 && await entendu() > avant, `${film} : le son Dolby est lu`); await quitter(); await propre(film);
}
// 3 bis. Son illisible : l'image continue, une phrase passe, une seule fois.
for (const [titre, autre] of [['Le Phare perdu (1984) (4K DV)', true], ['La Rivière muette (2001) (4K)', false]]) {
  const nom = autre ? 'MP2, avec une autre version' : 'MP2, version unique';
  await ctl('mode=ok&film=mp2.mkv'); await fiche(titre); await lire();
  const dit = await attend(avis, Boolean, 15000); p.ok(dit.includes('en MP2, que tivi ne peut pas lire'), `${nom} : ${dit}`);
  p.ok(/autre version existe/.test(dit) === autre, `${nom} : annoncée seulement si elle existe`); await img(autre ? '3-autre-version' : '3-unique');
  const t0 = await p.js(`document.querySelector('video').currentTime`); await wait(1500);
  p.ok(await p.js(`document.querySelector('video').currentTime`) > t0 + 0.8, `${nom} : l'image avance`);
  if (autre) {
    await p.go('player-toggle'); await p.key('Down'); p.ok(/player-other/.test(await p.focus()), 'Bas mène à l’autre version : ' + await p.focus()); await img('3-autre');
    await p.go('player-options'); await p.key('OK'); await wait(400); p.ok(await p.js(`[...document.querySelectorAll('[data-tv-modal] button:disabled')].map(e=>e.innerText).join()`).then(x => /MP2 · non pris en charge/.test(x)), 'piste MP2 visible et grisée'); await img('3-pistes'); await p.key('Back');
    p.ok(await attend(avis, x => !x, 12000) === '', 'la phrase s’en va seule');
    await quitter(); await lire(); await wait(3000); p.ok(await avis() === '', 'elle ne revient pas à la relance');
  }
  await quitter(); await propre(nom);
}
// 4. Français en MP2, anglais lisible : l'anglais est lu, et c'est dit.
await ctl('mode=ok&film=melange-mp2.mkv'); await fiche('Le Phare perdu (1984) (FHD)'); await lire();
p.ok(/Français est en MP2.*Lecture en Anglais/i.test(await attend(avis, Boolean, 15000)), 'autre langue : ' + await avis()); await img('4-langue');
p.ok(await p.js(`document.querySelector('video').webkitAudioDecodedByteCount > 0`), 'le son anglais est lu'); await quitter(); await propre('autre langue');
// 5. Coupure en plein film, puis une chaîne en panne : un rond, puis la lecture reprend.
await ctl('mode=ok&film=film.mp4'); await fiche('La Rivière muette (2001) (4K)'); await lire(); await p.until(`document.querySelector('video').currentTime > 1`, 15000);
await p.js(`document.querySelector('video').dispatchEvent(new Event('error'))`); await wait(2500); await img('5-coupure');
p.ok(await attend(() => p.js(`document.querySelector('video').currentTime > 1`), Boolean, 15000) && await plein(), 'coupure : le film reprend seul'); await quitter(); await propre('coupure');
await ctl('mode=500'); await p.menu('live'); await p.key('Right'); await p.key('OK'); await wait(700); await p.key('OK'); await wait(6000); await img('5-chaine'); await propre('chaîne en panne');
await ctl('mode=ok&film=film.mp4');
p.bilan();
