// Puts the packaged page and the simulated TV into one file: build/tivi-apercu.mjs
import {mkdirSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root));
const html = 'text/html; charset=utf-8';
const js = 'text/javascript; charset=utf-8';
const files = {
  'index.html': [html, read('preview/index.html')],
  'tv.js': [js, read('preview/tv.js')],
  'licences.txt': [
    'text/plain; charset=utf-8',
    Buffer.concat([read('web/LICENSE-IPTVnator.md'), read('web/THIRD-PARTY.md')]),
  ],
};
for (const name of readdirSync(new URL('assets/assets/', root))) {
  if (/^index-.*\.js$/.test(name)) {
    files['app.js'] = [js, read(`assets/assets/${name}`)];
  } else if (name.endsWith('.woff2')) {
    files[name] = ['font/woff2', read(`assets/assets/${name}`)];
  }
}
for (const name of readdirSync(new URL('assets/', root))) {
  if (name.endsWith('.svg')) {
    files[name] = ['image/svg+xml', read(`assets/${name}`)];
  } else if (/^(remux|sound-\w+)\.js$/.test(name)) {
    files[name] = [js, read(`assets/${name}`)];
  }
}
const data = Object.fromEntries(
  Object.entries(files).map(([name, [type, body]]) => [
    name,
    {type, data: body.toString('base64')},
  ]),
);
mkdirSync(new URL('build/', root), {recursive: true});
writeFileSync(
  new URL('build/tivi-apercu.mjs', root),
  read('preview/server.mjs')
    .toString()
    .replace('{/* FILES */}', () => JSON.stringify(data)),
);
