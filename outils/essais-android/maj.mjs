import {adb, ouvre, page, wait} from './pil.mjs'; import {execFileSync} from 'node:child_process';
let p = await page(); await p.until(`document.querySelector('[name=url]')`); await p.add('demo'); await p.until(`document.querySelector('[data-focus=hero]')||document.activeElement?.dataset.focus==='home:live'`); await wait(3000);
await p.js(`localStorage.setItem('temoin-essai','présent')`); const avant = await p.js(`JSON.stringify({l:Object.keys(localStorage).length,o:location.origin})`); await wait(5000); p.close();
console.log('avant', avant); console.log(adb('install', '-r', process.argv[2]).trim().split('\n').pop()); ouvre(); await wait(5000);
p = await page(); await p.until(`document.querySelector('[data-focus=hero]')||document.activeElement?.dataset.focus==='home:live'`); await wait(2500);
p.ok(await p.js(`localStorage.getItem('temoin-essai')`) === 'présent', 'données de la 1.2.3 code 71 gardées après la mise à jour');
p.ok(!(await p.js(`!!document.querySelector('[name=url]')`)), 'la playlist est toujours là : pas d’écran d’ajout');
p.ok(await p.js(`innerWidth`) === 1920, 'page large de 1920 points'); p.ok(await p.js(`typeof TiviAndroid.openExternalPlayer`) === 'undefined', 'plus de lecteur externe');
console.log(adb('shell', 'dumpsys package io.tivi.androidtv | grep -E "versionCode|versionName"').trim()); p.shot('accueil124.png'); p.bilan();
