// Ouverture dans VLC : appui long, absence de VLC, adresse transmise, rien au journal.
import {adb, ouvre, page, wait} from './pil.mjs';
const S = 'http://127.0.0.1:4801', FAUX = process.argv[2]; try { adb('uninstall', 'org.videolan.vlc'); } catch {}
await fetch(S + '/ctl?lent=0&img=0&epg=0&mode=ok&film=film.mp4'); adb('logcat', '-c'); adb('shell', 'pm', 'clear', 'io.tivi.androidtv'); ouvre(); await wait(2500); const p = await page();
await p.until(`document.querySelector('[name=url]')`); await p.add('demo'); await p.until(`document.querySelector('[data-focus=hero]')||document.activeElement?.dataset.focus==='home:live'`); await wait(1200);
const ouvrir = async v => { for (let i = 0; i < 9 && !/^nav:/.test(await p.focus()); i++) await p.key('Left', 1, 250); for (let i = 0; i < 12 && !(await p.focus()).startsWith('nav:' + v); i++) await p.key(i < 7 ? 'Down' : 'Up', 1, 200); await p.key('OK'); await wait(1300); };
// Appui long réel : touche tenue 900 ms par le clavier virtuel de l'émulateur.
const long = async () => { const ev = (t, r) => p.cdp('Input.dispatchKeyEvent', {type: t, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, autoRepeat: r}); await ev('rawKeyDown', false); for (let i = 0; i < 9; i++) { await wait(100); await ev('rawKeyDown', true); } await ev('keyUp', false); await wait(400); };
const joue = () => p.js(`!!document.querySelector('.native-player.fullscreen')`);
await ouvrir('movies'); await p.key('OK'); await p.until(`document.activeElement?.dataset.focus==='detail-play'`); await wait(500);
p.ok(/OK maintenu : ouvrir dans VLC/.test(await p.js(`document.querySelector('main').innerText`)), 'la fiche explique l’appui long'); p.shot('vlc-fiche.png');
await long(); p.ok(/Regarder dans tivi.*Ouvrir dans VLC/s.test(await p.js(`document.querySelector('[data-tv-modal]')?.innerText ?? ''`)) && !await joue(), 'appui long : choix, sans lecture'); p.shot('vlc-choix.png');
await p.key('Back'); await wait(300); p.ok(/^detail-play/.test(await p.focus()), 'Retour revient au bouton');
await long(); await p.key('Down'); console.log('  choix :', await p.focus()); await p.key('OK'); await wait(1500); p.ok(/VLC n’est pas installé/.test(await p.js(`document.body.innerText`)) && !await joue(), 'VLC absent : message clair'); p.shot('vlc-absent.png');
adb('install', FAUX); await p.go('detail-play'); await wait(300); await long(); await p.key('Down'); await p.key('OK'); await wait(1800);
const recu = () => adb('shell', 'run-as', 'org.videolan.vlc', 'cat', 'files/recu').split('\n'); let r = recu();
p.ok(/^http:\/\/127\.0\.0\.1:4801\/movie\/demo\/demo\/\d+\.\w+$/.test(r[0]) && r[1] === 'video/*' && /Phare/.test(r[2]), 'VLC reçoit l’adresse et le titre : ' + r[2]);
adb('shell', 'input', 'keyevent', '4'); await wait(1200); p.ok(/^detail-play/.test(await p.focus()) && !await joue(), 'retour de VLC : la fiche, sans lecture'); const j = await (await fetch(S + '/journal')).json(); p.ok(j.max <= 1, 'une connexion au plus : ' + j.max);
await p.key('OK'); await wait(4500); p.ok(await joue(), 'appui court : lecture dans tivi'); for (let i = 0; i < 6 && await joue(); i++) await p.key('Back', 1, 600);
// La chaîne : démarrage neuf, et l'ancienne réponse effacée, pour ne pas relire celle du film.
adb('shell', 'run-as', 'org.videolan.vlc', 'rm', 'files/recu'); await p.js(`document.querySelector('[data-focus="nav:live"]').focus()`); await p.key('OK'); await wait(1500);
await p.until(`/Chaîne démo/.test(document.activeElement.textContent) && !!document.activeElement.dataset.hold`, 5000);
console.log('  chaîne :', await p.focus()); await long(); p.ok(/Ouvrir dans VLC/.test(await p.js(`document.querySelector('[data-tv-modal]')?.innerText ?? ''`)), 'chaîne : appui long propose VLC'); await p.go('hold:vlc').catch(() => {}); for (let i = 0; i < 6 && !/Ouvrir dans VLC/.test(await p.focus()); i++) await p.key('Down', 1, 250); await p.key('OK'); await wait(1800); r = recu(); p.ok(/^http:\/\/127\.0\.0\.1:4801\/(live\/)?demo\/demo\/\d+/.test(r[0]), 'VLC reçoit la chaîne : ' + r[2]);
const log = adb('logcat', '-d'); p.ok(!/\/demo\/demo\//.test(log), 'aucune adresse avec identifiants au journal'); adb('uninstall', 'org.videolan.vlc'); p.bilan();
