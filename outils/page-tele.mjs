// La page de la passerelle telle que la télé la sert elle-même, et le code que l'interface partage avec elle.
//   node outils/page-tele.mjs INTERFACE PAGE.html   (Android)
//   node outils/page-tele.mjs INTERFACE PAGE.ts     (Fire TV : src/gateway-page.ts)
// INTERFACE est une copie d'IPTVnator avec web/tivi.patch ; la page et son chiffrement restent dans passerelle/.
import {copyFileSync, readFileSync, writeFileSync} from 'node:fs';

const [src, sortie] = process.argv.slice(2);
const ici = chemin => new URL(`../${chemin}`, import.meta.url);
const lire = chemin => readFileSync(ici(chemin), 'utf8');
for (const nom of ['account', 'actions', 'lists', 'settings']) {
  copyFileSync(ici(`passerelle/${nom}.mjs`), `${src}/libs/tv/data-access/src/passerelle/${nom}.mjs`);
}
const version = /^version = "(.*)"/m.exec(lire('manifest.toml'))[1];
const secret = lire('passerelle/telephone/secret.min.js').trim();
if (/<\/script|<!--/i.test(secret)) throw new Error('secret.min.js fermerait la balise script.');
const page = lire('passerelle/page.html')
  .replace(/\{\{VERSION\}\}/g, version)
  .replace(/\{\{BUILD\}\}/g, '')
  .replace('{{STICK}}', 'yes')
  .replace('<!--SECRET-->', () => `<script>${secret}</script>`);
if (/\{\{|<!--SECRET/.test(page)) throw new Error('Un repère de page.html n’a pas été rempli.');
const texte = () => `// Fait par outils/page-tele.mjs : ne pas modifier.\n/* eslint-disable */\nexport const PAGE =\n  ${JSON.stringify(page).replace(/\u2028|\u2029/g, c => '\\u' + c.charCodeAt(0).toString(16))};\n`;
if (sortie) writeFileSync(sortie, sortie.endsWith('.ts') ? texte() : page);
