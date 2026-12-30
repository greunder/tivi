// Faux fournisseur : tout est inventé.
import http from 'node:http'; import {createReadStream, statSync, existsSync, readFileSync} from 'node:fs';
const D = process.env.ESSAIS + '/', P = +(process.env.FOURNISSEUR ?? 4801), now = () => Math.floor(Date.now()/1000);
const cats = { live: ['Démo Généralistes','Démo Sport','Démo Cinéma','Démo Jeunesse','Démo Musique','Démo Info'], vod: ['Démo Aventure','Démo Comédie','Démo Drame','Démo Science-fiction','Démo Famille','Démo Policier','Démo Documentaire','Démo Animation','Démo Classiques','Démo Courts métrages'], series: ['Démo Séries drame','Démo Séries comédie','Démo Mini-séries'] };
for (let i = 7; i <= 24; i++) cats.live.push(`Démo Thème ${i}`);
for (let i = 4; i <= 14; i++) cats.series.push(`Démo Séries ${i}`);
const A = ['Le Phare','La Rivière','Les Lanternes','Un Été','Le Dernier Train','La Maison','Le Jardin','Les Voisins','La Boussole','Le Grand Départ','Minuit','L’Atelier','La Traversée','Le Silence','Les Marées'], B = ['du Nord','oubliée','de papier','sans fin','pour demain','bleue','des songes'];
const title = n => `${A[n % 15]} ${B[(n * 3 + Math.floor(n / 15)) % 7]}`;
const count = [147, 220, 333, 14, 6, 175, 1, 131, 262, 90];
const films = count.flatMap((c, k) => Array.from({length: c}, (_, i) => ({k, i}))).map(({k}, n) => ({num: n+1, name: title(n), stream_type: 'movie', stream_id: 1000+n, stream_icon: `http://127.0.0.1:${P}/p/${n}.svg`, rating: '7', added: String(1700000000 - n*1000), category_id: String(k+1), container_extension: 'mp4'}));
// Un même film en plusieurs versions, et un film seul, pour les erreurs de lecture.
for (const [n, name] of ['Le Phare perdu (1984) (4K DV)', 'Le Phare perdu (1984) (FHD)', 'La Rivière muette (2001) (4K)', 'Le Silence perdu (1999) (4K)', 'La Marée close (2015) (HD)', 'Le Vallon sourd (2018) (HD)'].entries()) films.push({num: 9000+n, name, stream_type: 'movie', stream_id: 8000+n, stream_icon: '', rating: '7', added: '1700000000', category_id: '4', container_extension: 'mkv'});
const chans = Array.from({length: 1440}, (_, n) => ({num: n+1, name: `Chaîne démo ${n+1}`, stream_type: 'live', stream_id: 5000+n, stream_icon: '', epg_channel_id: `d${n}`, category_id: String(Math.floor(n/60)+1), tv_archive: n % 2, tv_archive_duration: n % 2 ? 3 : 0}));
const series = Array.from({length: 1400}, (_, n) => ({num: n+1, name: `Série ${title(n+3)}`, series_id: 9000+n, cover: `http://127.0.0.1:${P}/p/${n+50}.svg`, category_id: String(n%14+1), last_modified: '1700000000'}));
for (const [n, q] of ['4K DV', 'FHD'].entries()) series.push({num: 20001+n, name: `Les Marées perdues (2010) (${q})`, series_id: 20000+n, cover: '', category_id: '14', last_modified: '1500000000'});
const b = s => Buffer.from(s).toString('base64');
// Pannes à la demande : /ctl?mode=ok|500|403|refus|fige|muet ; /journal
let api = 200; const appels = [];
let epg = 0, lent = 0, liste = 0, img = 0, film = 'film.mp4', mode = 'ok', journal = [], ouverts = new Map(), max = 0;
const lignes = readFileSync(D+'hls/live.m3u8', 'utf8').split('\n'), segs = []; for (let i = 0; i < lignes.length; i++) { const m = lignes[i].match(/^#EXTINF:([\d.]+)/); if (m) segs.push({d: +m[1], f: lignes[i+1].trim()}); }
let t0 = Date.now(), arret = 0; const total = segs.reduce((a, s) => a + s.d, 0);
const direct = () => { const t = ((arret || Date.now()) - t0) / 1000 + 40; let a = 0, k = 0; while (k < segs.length && a + segs[k].d <= t % total) a += segs[k++].d; const de = Math.max(0, k - 5); return `#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:13\n#EXT-X-MEDIA-SEQUENCE:${de}\n` + segs.slice(de, k).map(s => `#EXTINF:${s.d},\n${s.f}\n`).join(''); };
http.createServer(async (q, r) => {
  // Un serveur que la page n'a pas le droit de lire : ses films n'ont pas l'autorisation d'usage.
  if (/\/movie\/ferme\//.test(q.url)) { const h = r.writeHead.bind(r); r.writeHead = (s, o = {}) => { delete o['access-control-allow-origin']; return h(s, o); }; }
  if (/action=get_(vod|series)_info/.test(q.url)) { journal.push({t: Date.now(), u: q.url.match(/action=.*/)[0].slice(0, 60)}); if (lent) await new Promise(x => setTimeout(x, lent)); if (lent < 0) return; }
  if (/action=(get_(vod|live)_streams|get_series(&|$))/.test(q.url) && /username=lent/.test(q.url) && liste) await new Promise(x => setTimeout(x, liste));
  if (/player_api.*(epg|simple_data)/.test(q.url) && epg) { if (epg < 0) return; await new Promise(x => setTimeout(x, epg)); }
  if (/^\/p\/.*fond/.test(q.url) && img) await new Promise(x => setTimeout(x, img));
  if (q.url.startsWith('/ctl')) { const x = new URL(q.url, 'http://x').searchParams; if (x.has('epg')) epg = +x.get('epg'); if (x.has('lent')) lent = +x.get('lent'); if (x.has('liste')) liste = +x.get('liste'); if (x.has('img')) img = +x.get('img'); if (x.has('api')) api = +x.get('api'); if (x.get('film')) film = x.get('film'); mode = x.get('mode') ?? mode; if (mode === 'fige') arret = Date.now(); else if (mode === 'ok' && arret) { t0 += Date.now() - arret; arret = 0; } if (x.get('coupe')) for (const s of ouverts.keys()) s.destroy(); r.writeHead(200, {'access-control-allow-origin': '*'}); return r.end('ok'); }
  // Les demandes à l'API, sans la lecture ; /ctl?api=403 les fait refuser.
  if (q.url.startsWith('/appels')) { r.writeHead(200); return r.end(JSON.stringify(appels)); }
  if (q.url.startsWith('/journal')) { r.writeHead(200, {'access-control-allow-origin': '*'}); const j = JSON.stringify({journal, max}); if (/vide/.test(q.url)) { journal = []; max = 0; } return r.end(j); }
  if (/\.(m3u8|ts|mp4|mkv)/.test(q.url)) {
    journal.push({t: Date.now(), u: q.url.split('/').pop().slice(0, 24), mode, r: q.headers.range});
    if (/\.ts|\.mp4|\.mkv/.test(q.url)) { ouverts.set(q.socket, 1); max = Math.max(max, ouverts.size); r.on('close', () => ouverts.delete(q.socket)); }
    if (mode === '500' || mode === '403') { r.writeHead(+mode, {'access-control-allow-origin': '*'}); return r.end(); }
    if (mode === 'refus') return q.socket.destroy();
    if (mode === 'muet') return;
    if (/m3u8/.test(q.url)) { r.writeHead(200, {'content-type': 'application/vnd.apple.mpegurl', 'access-control-allow-origin': '*'}); return r.end(direct()); }
  }
  const u = new URL(q.url, 'http://x'), a = u.searchParams.get('action');
  const json = v => { r.writeHead(200, {'content-type': 'application/json', 'access-control-allow-origin': '*'}); r.end(JSON.stringify(v)); };
  if (u.pathname === '/player_api.php') {
    appels.push(a ?? 'compte');
    if (api !== 200) { r.writeHead(api, {'access-control-allow-origin': '*'}); return r.end(); }
    const c = u.searchParams.get('category_id'), only = l => c && c !== '*' ? l.filter(x => x.category_id === c) : l;
    const cat = k => json(cats[k].map((n, i) => ({category_id: String(i+1), category_name: n, parent_id: 0})));
    if (!a) return json({user_info: {username: 'demo', auth: 1, status: 'Active', exp_date: /bientot/.test(q.url) ? String(Math.floor(Date.now() / 1000) + 2 * 86400) : null, max_connections: '2', active_cons: /bientot/.test(q.url) ? '2' : '0', allowed_output_formats: ['m3u8']}, server_info: {url: '127.0.0.1', port: String(P), server_protocol: 'http', timezone: 'Europe/Paris', timestamp_now: now()}});
    if (a === 'get_live_categories') return cat('live'); if (a === 'get_vod_categories') return cat('vod'); if (a === 'get_series_categories') return cat('series');
    if (a === 'get_live_streams') return json(only(chans)); if (a === 'get_vod_streams') return json(only(films)); if (a === 'get_series') return json(only(series));
    if (a === 'get_vod_info') { const f = films.find(x => x.stream_id == u.searchParams.get('vod_id')); return json({info: {...(f?.stream_id === 8003 ? {audio: {codec_name: 'dts'}, video: {codec_name: 'mpeg4'}} : f?.stream_id === 8004 ? {audio: {codec_name: 'dts'}, video: {codec_name: 'h264'}} : {}), name: f?.name, plot: 'Film de démonstration, inventé pour les essais.', backdrop_path: [`http://127.0.0.1:${P}/p/${(+u.searchParams.get('vod_id'))%97}.svg?fond`], duration_secs: film === 'film.mp4' ? 60 : 900, releasedate: '2024-01-01'}, movie_data: f}); }
    if (a === 'get_series_info') { const s = +u.searchParams.get('series_id'), k = s >= 20000 ? (s - 19999) * 1000 : 0; return json({info: {name: 'Série démo', plot: 'Inventée.', backdrop_path: [`http://127.0.0.1:${P}/p/${(+u.searchParams.get('series_id'))%97}.svg?fond`]}, seasons: [{season_number: 1, name: 'Saison 1'}, {season_number: 2, name: 'Saison 2'}], episodes: {1: Array.from({length: 8}, (_, i) => ({id: String(9900+k+i), episode_num: i+1, title: `Épisode ${i+1}`, container_extension: 'mp4', season: 1, info: {movie_image: `http://127.0.0.1:${P}/p/${i+20}.svg?fond`}})), 2: Array.from({length: 12}, (_, i) => ({id: String(9950+k+i), episode_num: i+1, title: `${series.find(x => x.series_id === s)?.name ?? 'Série'} - S02E${String(i+1).padStart(2,'0')}${['', ' - La marée monte', ' - Une très longue nuit passée à attendre le retour du dernier bateau'][(i+1)%3]}`, container_extension: 'mp4', season: 2, info: {movie_image: `http://127.0.0.1:${P}/p/${i+40}.svg?fond`}}))}}); }
    if (/epg/.test(a) || a === 'get_simple_data_table') { const h = now() - now()%3600 - (a === 'get_simple_data_table' ? 3*3600 : 0); return json({epg_listings: ['Le journal de démonstration','Magazine de la mer','Film du soir (démo)','Concert de démonstration','La météo','Documentaire démo'].map((t, i) => ({id: String(i), title: b(t), description: b('Programme inventé.'), start_timestamp: String(h+i*3600), stop_timestamp: String(h+(i+1)*3600), start: new Date((h+i*3600)*1000).toISOString().slice(0,19).replace('T',' '), end: new Date((h+(i+1)*3600)*1000).toISOString().slice(0,19).replace('T',' ')}))}); }
    return json([]);
  }
  const m = u.pathname.match(/^\/p\/(\d+)\.svg/);
  if (m) { const n = +m[1], h = n * 47 % 360; r.writeHead(200, {'content-type': 'image/svg+xml'}); return r.end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="hsl(${h} 55% 42%)"/><stop offset="1" stop-color="hsl(${(h+60)%360} 60% 16%)"/></linearGradient></defs><rect width="200" height="300" fill="url(#g)"/><circle cx="${50+n*37%100}" cy="${90+n*23%80}" r="${28+n%5*8}" fill="hsl(${(h+180)%360} 60% 70%)" opacity=".75"/><path d="M0 230Q${n*31%200} ${180+n%40} 200 235V300H0Z" fill="#0008"/></svg>`); }
  let f = /m3u8$/.test(u.pathname) ? 'hls/live.m3u8' : /\.ts$/.test(u.pathname) ? 'hls/' + u.pathname.split('/').pop() : /^\/movie\/versions\//.test(u.pathname) ? 'versions.mkv' : /^\/movie\/ferme\//.test(u.pathname) ? process.env.FERME ?? 'hevc.mp4' : film;
  if (!existsSync(D+f)) { r.writeHead(404); return r.end(); }
  const size = statSync(D+f).size, type = f.endsWith('m3u8') ? 'application/vnd.apple.mpegurl' : f.endsWith('.ts') ? 'video/mp2t' : 'video/mp4';
  const g = q.headers.range?.match(/bytes=(\d+)-(\d*)/), s = g ? +g[1] : 0, e = g && g[2] ? Math.min(+g[2], size-1) : size-1;
  r.writeHead(g ? 206 : 200, {'content-type': type, 'accept-ranges': 'bytes', 'content-length': e-s+1, 'access-control-allow-origin': '*', ...(g ? {'content-range': `bytes ${s}-${e}/${size}`} : {})}); createReadStream(D+f, {start: s, end: e}).pipe(r);
}).listen(P, '127.0.0.1', () => console.log('mock'));
