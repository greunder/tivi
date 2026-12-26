// lit quelques titres de démonstration pour remplir l'historique
import {wait} from './base.mjs';
export async function graine(p, n = {live: 2, movies: 3, series: 2}) {
  const sortir = async () => { for (let i = 0; i < 6 && await p.js(`!!document.querySelector('.native-player.fullscreen')`); i++) { await p.key('Back'); await wait(500); } };
  for (const [v, c] of Object.entries(n)) for (let k = 0; k < c; k++) {
    await p.menu(v); await wait(700);
    if (v === 'live') { await p.key('Down', k + 1); await p.key('OK'); await wait(1500); await p.key('OK'); await wait(3500); await sortir(); }
    else { await p.js(`document.querySelectorAll('.catalog-results [data-virtual-index]')[${k + 1}].focus()`); await p.key('OK'); await wait(2200); await p.go('detail-play'); await p.key('OK'); await wait(14500 + k * 2000); await sortir(); }
    console.log('  lu', v, k, await p.focus());
  }
}
