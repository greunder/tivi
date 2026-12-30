// Dessine la bannière et les icônes à partir de web/icon.svg, sans changer leurs proportions.
//   node android/images.mjs DOSSIER_RES
import {spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';

const res = process.argv[2];
const web = new URL('../web/', import.meta.url);
const svg = nom => readFileSync(new URL(nom, web), 'utf8');
const icone = svg('icon.svg');
const mot = /<g transform="translate\(256 256\)[^>]*>([\s\S]*)<\/g>/.exec(icone)[1];
// L'icône adaptative ne montre à coup sûr qu'un cercle de 66 dp sur 108.
const avant = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108"><g transform="translate(54 54) scale(.136) translate(-258 -248)">${mot}</g></svg>`;
// L'accueil de la télé montre la bannière en petit : le nom seul, centré, y reste lisible.
const banniere = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#17161f"/><stop offset="1" stop-color="#2a2140"/></linearGradient></defs><rect width="320" height="180" fill="url(#b)"/><g transform="translate(160 90) scale(.42) translate(-265.5 -248)">${mot}</g></svg>`;
const tmp = mkdtempSync(`${tmpdir()}/tivi-images-`);
const images = [];
const densites = {mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4};
for (const [nom, x] of Object.entries(densites)) {
  if (x >= 2) images.push([banniere, 160 * x, 90 * x, `drawable-${nom}/banniere`]);
  images.push([icone, 48 * x, 48 * x, `mipmap-${nom}/ic_launcher`]);
  images.push([avant, 108 * x, 108 * x, `mipmap-${nom}/ic_launcher_avant`]);
}
// Une seule page, une seule photo, puis chaque image y est découpée.
let y = 0;
const places = images.map(([source, l, h]) => {
  const place = [l, h, y];
  y += h;
  return [place, `<img style="position:absolute;left:0;top:${place[2]}px;width:${l}px;height:${h}px" src="data:image/svg+xml;base64,${Buffer.from(source).toString('base64')}">`];
});
writeFileSync(`${tmp}/p.html`, `<body style="margin:0;background:transparent">${places.map(p => p[1]).join('')}`);
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
spawnSync(chrome, ['--headless=new', '--no-first-run', `--user-data-dir=${tmp}/profil`, '--default-background-color=00000000', '--force-device-scale-factor=1', `--window-size=700,${y}`, `--screenshot=${tmp}/p.png`, `file://${tmp}/p.html`], {stdio: 'ignore', timeout: 30000});
images.forEach(([, l, h, nom], n) => {
  mkdirSync(`${res}/${nom.split('/')[0]}`, {recursive: true});
  const opaque = !nom.endsWith('_avant');
  const fait = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', `${tmp}/p.png`, '-vf', `crop=${l}:${h}:0:${places[n][0][2]}`, '-frames:v', '1', '-pix_fmt', opaque ? 'rgb24' : 'rgba', `${res}/${nom}.png`], {stdio: 'inherit'});
  if (fait.status !== 0) throw new Error(`Image non dessinée : ${nom}`);
});
mkdirSync(`${res}/mipmap-anydpi-v26`, {recursive: true});
mkdirSync(`${res}/values`, {recursive: true});
writeFileSync(`${res}/mipmap-anydpi-v26/ic_launcher.xml`, '<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n  <background android:drawable="@color/fond" />\n  <foreground android:drawable="@mipmap/ic_launcher_avant" />\n</adaptive-icon>\n');
writeFileSync(`${res}/values/couleurs.xml`, '<resources><color name="fond">#17161f</color></resources>\n');
