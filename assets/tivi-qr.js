/* Offline QR code helper for Tivi (Réglages > Passerelle web).
 * Renders an inline SVG QR code encoding <gateway-url>/#code=<6digits>
 * whenever both .companion-address and .companion-page-code are visible.
 * QR encoder (byte mode, level M, versions 1-10) after Project Nayuki (MIT License).
 */
(function () {
  'use strict';
  function qrSvg(text) {
    var data = new TextEncoder().encode(text);
    var ECC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
    var BLK = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
    var raw = function (v) {
      var n = (16 * v + 128) * v + 64;
      if (v >= 2) {
        var a = (v / 7 | 0) + 2;
        n -= (25 * a - 10) * a - 55;
        if (v >= 7) n -= 36;
      }
      return n;
    };
    var dlen = function (v) { return (raw(v) >> 3) - ECC[v] * BLK[v]; };
    var v = 1;
    while (data.length > dlen(v) - (v < 10 ? 2 : 3)) {
      if (++v > 10) return null;
    }
    var sz = v * 4 + 17;
    var m = [];
    var fn = [];
    for (var ri = 0; ri < sz; ri++) {
      m.push(new Uint8Array(sz));
      fn.push(new Uint8Array(sz));
    }
    var set = function (x, y, d) { m[y][x] = d ? 1 : 0; fn[y][x] = 1; };
    var finder = function (x, y) {
      for (var dy = -4; dy <= 4; dy++) {
        for (var dx = -4; dx <= 4; dx++) {
          var xx = x + dx, yy = y + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
          if (xx >= 0 && xx < sz && yy >= 0 && yy < sz) set(xx, yy, d !== 2 && d !== 4);
        }
      }
    };
    var fmt = function (mk) {
      var r = mk;
      for (var i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      var b = ((mk << 10) | r) ^ 0x5412;
      for (i = 0; i <= 5; i++) set(8, i, (b >>> i) & 1);
      set(8, 7, (b >>> 6) & 1); set(8, 8, (b >>> 7) & 1); set(7, 8, (b >>> 8) & 1);
      for (i = 9; i < 15; i++) set(14 - i, 8, (b >>> i) & 1);
      for (i = 0; i < 8; i++) set(sz - 1 - i, 8, (b >>> i) & 1);
      for (i = 8; i < 15; i++) set(8, sz - 15 + i, (b >>> i) & 1);
      set(8, sz - 8, 1);
    };
    for (var i = 0; i < sz; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    finder(3, 3); finder(sz - 4, 3); finder(3, sz - 4);
    if (v > 1) {
      var n = (v / 7 | 0) + 2;
      var st = ((v * 4 + n * 2 + 1) / (n * 2 - 2) | 0) * 2;
      var al = []; al[0] = 6;
      for (i = n - 1; i >= 1; i--) al[i] = v * 4 + 10 - (n - 1 - i) * st;
      for (i = 0; i < n; i++) {
        for (var j = 0; j < n; j++) {
          if ((i || j) && (i || j !== n - 1) && (i !== n - 1 || j)) {
            for (var dy = -2; dy <= 2; dy++) {
              for (var dx = -2; dx <= 2; dx++) {
                set(al[i] + dx, al[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
              }
            }
          }
        }
      }
    }
    fmt(0);
    if (v >= 7) {
      var rv = v;
      for (i = 0; i < 12; i++) rv = (rv << 1) ^ ((rv >>> 11) * 0x1F25);
      var bv = (v << 12) | rv;
      for (i = 0; i < 18; i++) {
        var dv = (bv >>> i) & 1, a = sz - 11 + i % 3, c = i / 3 | 0;
        set(a, c, dv); set(c, a, dv);
      }
    }
    var dc = new Uint8Array(dlen(v));
    var at = 0;
    var app = function (val, bits) {
      for (var k = bits - 1; k >= 0; k--, at++) {
        if ((val >>> k) & 1) dc[at >>> 3] |= 0x80 >>> (at & 7);
      }
    };
    app(4, 4); app(data.length, v < 10 ? 8 : 16);
    for (i = 0; i < data.length; i++) app(data[i], 8);
    var cap = dc.length * 8;
    app(0, Math.min(4, cap - at)); app(0, (8 - at % 8) % 8);
    for (var pad = 0xEC; at < cap; pad ^= 0xFD) app(pad, 8);
    var gf = function (x, y) {
      var z = 0;
      for (var k = 7; k >= 0; k--) {
        z = (z << 1) ^ ((z >>> 7) * 0x11D);
        z ^= ((y >>> k) & 1) * x;
      }
      return z;
    };
    var blocks = BLK[v], ecc = ECC[v], rt = raw(v) >> 3;
    var sb = blocks - rt % blocks, sl = rt / blocks | 0;
    var div = new Uint8Array(ecc); div[ecc - 1] = 1;
    var rt0 = 1;
    for (i = 0; i < ecc; i++) {
      for (j = 0; j < ecc; j++) {
        div[j] = gf(div[j], rt0);
        if (j + 1 < ecc) div[j] ^= div[j + 1];
      }
      rt0 = gf(rt0, 2);
    }
    var all = [];
    var k0 = 0;
    for (i = 0; i < blocks; i++) {
      var len = sl - ecc + (i < sb ? 0 : 1);
      var blk = new Uint8Array(sl + 1);
      var rem = new Uint8Array(ecc);
      blk.set(dc.subarray(k0, k0 + len));
      for (var p = k0; p < k0 + len; p++) {
        var f = dc[p] ^ rem[0];
        rem.copyWithin(0, 1);
        rem[ecc - 1] = 0;
        for (j = 0; j < ecc; j++) rem[j] ^= gf(div[j], f);
      }
      blk.set(rem, sl + 1 - ecc);
      k0 += len;
      all.push(blk);
    }
    var cw = [];
    for (i = 0; i <= sl; i++) {
      for (j = 0; j < blocks; j++) {
        if (i !== sl - ecc || j >= sb) cw.push(all[j][i]);
      }
    }
    var ci = 0;
    for (var right = sz - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vt = 0; vt < sz; vt++) {
        for (var jj = 0; jj < 2; jj++) {
          var x = right - jj;
          var y = ((right + 1) & 2) === 0 ? sz - 1 - vt : vt;
          if (!fn[y][x] && ci < cw.length * 8) {
            m[y][x] = (cw[ci >>> 3] >>> (7 - (ci & 7))) & 1;
            ci++;
          }
        }
      }
    }
    var inv = function (mk, xx, yy) {
      switch (mk) {
        case 0: return (xx + yy) % 2 === 0;
        case 1: return yy % 2 === 0;
        case 2: return xx % 3 === 0;
        case 3: return (xx + yy) % 3 === 0;
        case 4: return ((xx / 3 | 0) + (yy / 2 | 0)) % 2 === 0;
        case 5: return xx * yy % 2 + xx * yy % 3 === 0;
        case 6: return (xx * yy % 2 + xx * yy % 3) % 2 === 0;
        default: return ((xx + yy) % 2 + xx * yy % 3) % 2 === 0;
      }
    };
    var xor = function (mk) {
      for (var yy = 0; yy < sz; yy++) {
        for (var xx = 0; xx < sz; xx++) {
          if (!fn[yy][xx] && inv(mk, xx, yy)) m[yy][xx] ^= 1;
        }
      }
    };
    var F = '10111010000', FR = '00001011101';
    var pen = function () {
      var s = 0, dk = 0;
      for (var pass = 0; pass < 2; pass++) {
        for (var aa = 0; aa < sz; aa++) {
          var run = 1, str = '';
          for (var bb = 0; bb < sz; bb++) {
            var ch = pass ? m[bb][aa] : m[aa][bb];
            str += ch;
            if (bb) {
              if (ch === (pass ? m[bb - 1][aa] : m[aa][bb - 1])) run++;
              else { if (run >= 5) s += run - 2; run = 1; }
            }
          }
          if (run >= 5) s += run - 2;
          for (bb = 0; bb + 11 <= sz; bb++) {
            var sub = str.slice(bb, bb + 11);
            if (sub === F || sub === FR) s += 40;
          }
        }
      }
      for (var yy = 0; yy < sz; yy++) {
        for (var xx = 0; xx < sz; xx++) {
          dk += m[yy][xx];
          if (xx + 1 < sz && yy + 1 < sz && m[yy][xx] === m[yy][xx + 1] && m[yy][xx] === m[yy + 1][xx] && m[yy][xx] === m[yy + 1][xx + 1]) s += 3;
        }
      }
      var tot = sz * sz;
      return s + (Math.ceil(Math.abs(dk * 20 - tot * 10) / tot) - 1) * 10;
    };
    var best = 1e9, bm = 0;
    for (var mk = 0; mk < 8; mk++) {
      xor(mk); fmt(mk);
      var sc = pen();
      if (sc < best) { best = sc; bm = mk; }
      xor(mk);
    }
    xor(bm); fmt(bm);
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + sz + ' ' + sz);
    svg.setAttribute('width', '220');
    svg.setAttribute('height', '220');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'QR code');
    svg.style.display = 'block';
    svg.style.shapeRendering = 'crispEdges';
    var path = document.createElementNS(NS, 'path');
    var d = '';
    for (var py = 0; py < sz; py++) {
      for (var px = 0; px < sz; px++) {
        if (m[py][px]) d += 'M' + px + ',' + py + 'h1v1h-1z';
      }
    }
    path.setAttribute('d', d);
    path.setAttribute('fill', '#000');
    svg.appendChild(path);
    return svg;
  }

  var lastUrl = '';
  function hideUpdateDateNotice() {
    var ps = document.querySelectorAll('p.muted');
    for (var pi = 0; pi < ps.length; pi++) {
      var txt = ps[pi].textContent || '';
      if (txt.indexOf('date de mise à jour remplace') !== -1 || txt.indexOf('Uses update dates when added dates are unavailable') !== -1) {
        ps[pi].style.display = 'none';
      }
    }
  }
  function sync() {
    hideUpdateDateNotice();
    var box = document.getElementById('tivi-companion-qr');
    var section = document.querySelector('section.companion-settings');
    if (!section) { if (box) box.remove(); lastUrl = ''; return; }
    var addrEl = section.querySelector('.companion-address');
    var pageCodeEl = section.querySelector('.companion-page-code');
    var pairBox = section.querySelector('.companion-code');
    var addr = addrEl ? addrEl.textContent.trim().replace(/\/+$/, '') : '';
    var code = '';
    var isPair = false;
    if (pageCodeEl) {
      code = pageCodeEl.textContent.replace(/\D/g, '');
    } else if (pairBox) {
      isPair = true;
      var strongs = pairBox.querySelectorAll('strong');
      for (var si = 0; si < strongs.length; si++) {
        var digits = strongs[si].textContent.replace(/\D/g, '');
        if (strongs[si] !== addrEl && digits.length === 6) {
          code = digits;
          break;
        }
      }
    }
    if (!/^https?:\/\//i.test(addr) || code.length !== 6) {
      if (box) box.remove();
      lastUrl = '';
      return;
    }
    var url = isPair ? (addr + '/#code=' + code) : (addr + '/#code=' + code);
    var label = isPair ? ('Scannez (code : ' + code.slice(0, 3) + ' ' + code.slice(3) + ')') : 'Scannez pour ouvrir la passerelle';
    if (box && lastUrl === url + '|' + label) return;
    lastUrl = url + '|' + label;
    if (box) box.remove();
    var svg = qrSvg(url);
    if (!svg) return;
    var wrap = document.createElement('div');
    wrap.id = 'tivi-companion-qr';
    wrap.style.cssText = 'display:inline-flex;flex-direction:column;align-items:center;background:#fff;color:#111;padding:12px;border-radius:12px;margin:0 0 0 28px;vertical-align:middle;flex-shrink:0;';
    var cap = document.createElement('span');
    cap.textContent = label;
    cap.style.cssText = 'font-size:15px;font-weight:600;margin-top:8px;white-space:nowrap;';
    wrap.appendChild(svg);
    wrap.appendChild(cap);
    if (pairBox) {
      pairBox.style.display = 'flex';
      pairBox.style.flexWrap = 'wrap';
      pairBox.style.alignItems = 'center';
      pairBox.style.gap = '12px 24px';
      pairBox.appendChild(wrap);
    } else {
      var steps = section.querySelector('.companion-steps');
      wrap.style.margin = '12px 0 18px';
      if (steps && steps.parentNode) {
        steps.parentNode.insertBefore(wrap, steps.nextSibling);
      } else {
        section.appendChild(wrap);
      }
    }
  }

  var scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(function () { scheduled = false; sync(); }, 80);
  }
  if (document.body) {
    new MutationObserver(schedule).observe(document.body, {childList: true, subtree: true, characterData: true});
    schedule();
  } else {
    document.addEventListener('DOMContentLoaded', function () {
      new MutationObserver(schedule).observe(document.body, {childList: true, subtree: true, characterData: true});
      schedule();
    });
  }
})();
