// npm run essais : parcourt toutes les vues dans Chrome, avec un fournisseur inventé et l'aperçu de l'app.
// Vérifie que chaque vue s'ouvre et remonte tout en haut, et que seule la touche OK valide.
// Il faut Google Chrome (ou CHROME=chemin) et ffmpeg, qui fabrique les vidéos d'essai.
import {spawn, spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const ici = fileURLToPath(new URL('./', import.meta.url));
const racine = fileURLToPath(new URL('../../', import.meta.url));
const dossier = racine + 'build/essais';
mkdirSync(dossier + '/hls', {recursive: true});
const image = ['-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440'];
const code = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '50', '-c:a', 'aac'];
const ffmpeg = (...args) => {
  if (spawnSync('ffmpeg', ['-v', 'error', '-y', ...image, ...args.filter((a, n) => a === '-i' || args[n - 1] === '-i'), '-t', '60', ...code, ...args.filter((a, n) => a !== '-i' && args[n - 1] !== '-i')], {stdio: 'inherit'}).status !== 0)
    throw new Error('ffmpeg est nécessaire pour fabriquer les vidéos d’essai.');
};
if (!existsSync(dossier + '/film.mp4')) ffmpeg('-movflags', '+faststart', dossier + '/film.mp4');
// Un film avec les sons français et original, et des sous-titres dans les deux langues.
if (!existsSync(dossier + '/versions.mkv')) {
  const textes = ['Sous-titre français', 'English subtitle'].map((texte, n) => {
    const f = `${dossier}/${n}.srt`;
    writeFileSync(f, `1\n00:00:01,000 --> 00:00:58,000\n${texte}\n`);
    return ['-i', f];
  }).flat();
  const langue = (piste, code) => [`-metadata:s:${piste}`, `language=${code}`];
  ffmpeg('-i', textes[1], '-i', textes[3], '-map', '0:v', '-map', '1:a', '-map', '1:a', '-map', '2', '-map', '3', '-c:s', 'srt',
    ...langue('a:0', 'fra'), ...langue('a:1', 'eng'), ...langue('s:0', 'fra'), ...langue('s:1', 'eng'), dossier + '/versions.mkv');
}
// Des sons et une image à lire autrement, ou que rien ne lit ici, et un fichier abîmé.
const inconnu = (nom, ...args) => existsSync(`${dossier}/${nom}`) || ffmpeg('-map', '0:v', '-map', '1:a', '-ac', '6', '-strict', '-2', ...args, `${dossier}/${nom}`);
inconnu('dts.mkv', '-c:a', 'dca');
inconnu('truehd.mkv', '-c:a', 'truehd');
inconnu('mp2.mkv', '-ac', '2', '-c:a', 'mp2');
inconnu('melange-mp2.mkv', '-map', '1:a', '-ac', '2', '-c:a:0', 'mp2', '-c:a:1', 'ac3', '-metadata:s:a:0', 'language=fra', '-metadata:s:a:1', 'language=eng');
inconnu('melange-dts.mkv', '-map', '1:a', '-c:a:0', 'dca', '-c:a:1', 'ac3', '-metadata:s:a:0', 'language=fra', '-metadata:s:a:1', 'language=eng');
inconnu('double-dts.mkv', '-map', '1:a', '-c:a:0', 'dca', '-c:a:1', 'eac3', '-metadata:s:a:0', 'language=fra', '-metadata:s:a:1', 'language=fra');
inconnu('image.mkv', '-c:v', 'mpeg2video');
inconnu('hevc.mp4', '-c:v', 'libx265', '-tag:v', 'hvc1', '-c:a', 'eac3', '-movflags', '+faststart');
if (!existsSync(dossier + '/abime.mkv')) writeFileSync(dossier + '/abime.mkv', Buffer.alloc(400000, 7));
if (!existsSync(dossier + '/hls/live.m3u8'))
  ffmpeg('-f', 'hls', '-hls_time', '4', '-hls_list_size', '0', '-hls_segment_filename', dossier + '/hls/s%03d.ts', dossier + '/hls/live.m3u8');
if (spawnSync('node', [racine + 'preview/build.mjs'], {stdio: 'inherit'}).status !== 0) process.exit(1);

const env = {...process.env, ESSAIS: dossier, PORT: '4711', NO_OPEN: '1', PASSERELLE_ESSAI: '4793'};
const serveur = (f, port) => spawn('node', [f], {env: port ? {...env, FOURNISSEUR: String(port)} : env, stdio: 'ignore'});
const repond = async port => {
  for (let i = 0; i < 100 && !(await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false)); i++) await new Promise(r => setTimeout(r, 100));
};
const apercu = serveur(racine + 'build/tivi-apercu.mjs');
await repond(4711);
// Chaque groupe a son propre Chrome et son propre fournisseur, qu'il peut mettre en panne ; six avancent en même temps.
const seuls = ['haut', 'fiches', 'rubriques', 'versions', 'langue', 'barre', 'couleur', 'avertir', 'ferme', 'erreurs', 'sauvegarde', 'noms', 'blocs', 'colonnes', 'panneau', 'infos', 'passerelle-cle'], demandes = process.argv.slice(2);
const groupes = demandes.length > 1 && demandes.every(d => seuls.includes(d)) ? demandes.map(d => d === 'blocs' ? ['ferme.mjs', 'blocs'] : [d + '.mjs']) : seuls.includes(process.argv[2]) ? [process.argv[2] === 'blocs' ? ['ferme.mjs', 'blocs'] : [process.argv[2] + '.mjs', ...process.argv.slice(3)]] : process.argv.length > 2
  ? [['vues.mjs', ...process.argv.slice(2)]]
  : [['avertir.mjs'], ['ferme.mjs'], ['ferme.mjs', 'blocs'], ['erreurs.mjs'], ['sauvegarde.mjs'], ['noms.mjs'], ['haut.mjs'], ['versions.mjs'], ['langue.mjs'], ['barre.mjs'], ['couleur.mjs'], ['colonnes.mjs'], ['panneau.mjs'], ['infos.mjs'], ['passerelle-cle.mjs'], ['rubriques.mjs', 'vides'], ['rubriques.mjs', 'listes'], ['rubriques.mjs', 'retours'], ['fiches.mjs'], ['vues.mjs', 'accueil', 'historique', 'lecteur'], ['vues.mjs', 'direct', 'films', 'series', 'favoris', 'recherche', 'film'],
     ['vues.mjs', 'reglages'], ['vues.mjs', 'menus', 'favoris2']];
let place = 0;
const joue = async ([essai, ...vues], n) => {
  const port = 4810 + n, fournisseur = serveur(ici + 'fournisseur.mjs', port);
  await repond(port);
  return new Promise(fin => {
  let texte = '';
  // Un essai qui ne finit pas compte comme un échec.
  const fin6 = setTimeout(() => { texte += '\nÉCHEC : essai trop long, arrêté'; c.kill(); }, 6 * 60000);
  const c = spawn('node', [ici + essai, ...vues], {env: {...env, CDP: String(9360 + 3 * n), FOURNISSEUR: String(port)}});
  for (const s of [c.stdout, c.stderr]) s.on('data', d => (texte += d));
  c.on('close', code => { clearTimeout(fin6); fournisseur.kill(); console.log(`\n=== ${essai} ${vues.join(' ')}\n${texte}`); fin(code ?? 1); });
  });
};
const codes = [];
await Promise.all(Array.from({length: 6}, async () => { while (place < groupes.length) { const n = place++; codes[n] = await joue(groupes[n], n); } }));
apercu.kill();
process.exit(codes.some(Boolean) ? 1 : 0);
