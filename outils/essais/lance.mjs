// npm run essais : parcourt toutes les vues dans Chrome, avec un fournisseur inventé et l'aperçu de l'app.
// Vérifie que chaque vue s'ouvre et remonte tout en haut, et que seule la touche OK valide.
// Il faut Google Chrome (ou CHROME=chemin) et ffmpeg, qui fabrique les vidéos d'essai.
import {spawn, spawnSync} from 'node:child_process';
import {existsSync, mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const ici = fileURLToPath(new URL('./', import.meta.url));
const racine = fileURLToPath(new URL('../../', import.meta.url));
const dossier = racine + 'build/essais';
mkdirSync(dossier + '/hls', {recursive: true});
const image = ['-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440'];
const code = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '50', '-c:a', 'aac'];
const ffmpeg = (...args) => {
  if (spawnSync('ffmpeg', ['-v', 'error', '-y', ...image, '-t', '60', ...code, ...args], {stdio: 'inherit'}).status !== 0)
    throw new Error('ffmpeg est nécessaire pour fabriquer les vidéos d’essai.');
};
if (!existsSync(dossier + '/film.mp4')) ffmpeg('-movflags', '+faststart', dossier + '/film.mp4');
if (!existsSync(dossier + '/hls/live.m3u8'))
  ffmpeg('-f', 'hls', '-hls_time', '4', '-hls_list_size', '0', '-hls_segment_filename', dossier + '/hls/s%03d.ts', dossier + '/hls/live.m3u8');
if (spawnSync('node', [racine + 'preview/build.mjs'], {stdio: 'inherit'}).status !== 0) process.exit(1);

const env = {...process.env, ESSAIS: dossier, PORT: '4711', NO_OPEN: '1'};
const serveurs = [ici + 'fournisseur.mjs', racine + 'build/tivi-apercu.mjs'].map(f => spawn('node', [f], {env, stdio: 'ignore'}));
for (const port of [4801, 4711])
  for (let i = 0; i < 100; i++) {
    if (await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false)) break;
    await new Promise(r => setTimeout(r, 100));
  }
// Chaque groupe a son propre Chrome : ils avancent en même temps.
const groupes = ['haut', 'fiches', 'rubriques'].includes(process.argv[2]) ? [[process.argv[2] + '.mjs', ...process.argv.slice(3)]] : process.argv.length > 2
  ? [['vues.mjs', ...process.argv.slice(2)]]
  : [['haut.mjs'], ['rubriques.mjs', 'vides'], ['rubriques.mjs', 'listes'], ['rubriques.mjs', 'retours'], ['fiches.mjs'], ['vues.mjs', 'accueil', 'historique', 'lecteur'], ['vues.mjs', 'direct', 'films', 'series', 'favoris', 'recherche', 'film'],
     ['vues.mjs', 'reglages'], ['vues.mjs', 'menus', 'favoris2']];
const codes = await Promise.all(groupes.map(async ([essai, ...vues], n) => {
  await new Promise(r => setTimeout(r, n * 1500));
  return new Promise(fin => {
  let texte = '';
  const c = spawn('node', [ici + essai, ...vues], {env: {...env, CDP: String(9360 + n)}});
  for (const s of [c.stdout, c.stderr]) s.on('data', d => (texte += d));
  c.on('close', code => { console.log(`\n=== ${essai} ${vues.join(' ')}\n${texte}`); fin(code); });
  });
}));
serveurs.forEach(s => s.kill());
process.exit(codes.some(Boolean) ? 1 : 0);
