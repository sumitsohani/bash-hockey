// The grey-green LCD from the scoreboard, drawn segment by segment. Used on the building and the HUD.
const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g', ' ': '', O: 'abcdef', T: 'fged', P: 'abfge' };

function digit(g, ch, x, y, w, h, on, off) {
  const t = h * 0.13, k = t * 0.18, m = h / 2;
  const hs = (yy) => [[x + t * .5 + k, yy], [x + t + k, yy - t / 2], [x + w - t - k, yy - t / 2], [x + w - t * .5 - k, yy], [x + w - t - k, yy + t / 2], [x + t + k, yy + t / 2]];
  const vs = (xx, a, b) => [[xx, a + k], [xx + t / 2, a + t / 2 + k], [xx + t / 2, b - t / 2 - k], [xx, b - k], [xx - t / 2, b - t / 2 - k], [xx - t / 2, a + t / 2 + k]];
  const P = {
    a: hs(y + t / 2), g: hs(y + m), d: hs(y + h - t / 2),
    f: vs(x + t / 2, y + t / 2, y + m), b: vs(x + w - t / 2, y + t / 2, y + m),
    e: vs(x + t / 2, y + m, y + h - t / 2), c: vs(x + w - t / 2, y + m, y + h - t / 2),
  };
  const lit = SEG[ch] ?? '';
  for (const s in P) {
    g.fillStyle = lit.includes(s) ? on : off;
    g.beginPath(); P[s].forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p[0], p[1])); g.closePath(); g.fill();
  }
}

// v = { a, b, time: 'M:SS' or 'OT', period, blinkA, blinkB, paused }
export function drawLCD(g, W, H, v) {
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#9aa58c'); bg.addColorStop(0.5, '#a9b39a'); bg.addColorStop(1, '#8b967d');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.save();
  g.transform(1, 0, -0.07, 1, H * 0.05, 0);
  const on = '#14190f', off = 'rgba(20,25,15,0.055)';
  const h = H * 0.66, w = h * 0.52, y = H * 0.17, gap = w * 0.24;
  const pair = (n, x, show) => { const s = String(Math.min(99, n)).padStart(2, ' '); for (let i = 0; i < 2; i++) digit(g, show ? s[i] : ' ', x + i * (w + gap), y, w, h, on, off); };
  pair(v.a, W * 0.05, !v.blinkA);
  pair(v.b, W * 0.95 - 2 * w - gap, !v.blinkB);
  const th = h * 0.82, tw = th * 0.52, ty = y + (h - th) / 2, tg = tw * 0.24;
  if (v.time === 'OT') { digit(g, 'O', W / 2 - tw - tg / 2, ty, tw, th, on, off); digit(g, 'T', W / 2 + tg / 2, ty, tw, th, on, off); }
  else {
    const [m, s] = v.time.split(':'), total = 3 * tw + 2 * tg + tw * 0.5, x0 = W / 2 - total / 2;
    const sh = !v.paused;
    digit(g, sh ? m.at(-1) : ' ', x0, ty, tw, th, on, off);
    g.fillStyle = sh ? on : off;
    const cx = x0 + tw + tg + tw * 0.08, r = th * 0.075;
    for (const f of [0.3, 0.7]) g.fillRect(cx, ty + th * f - r, r * 2, r * 2);
    digit(g, sh ? s[0] : ' ', cx + r * 2 + tg, ty, tw, th, on, off);
    digit(g, sh ? s[1] : ' ', cx + r * 2 + 2 * tg + tw, ty, tw, th, on, off);
  }
  for (let i = 0; i < 3; i++) { // period pips
    g.fillStyle = v.period > i ? on : off;
    g.fillRect(W / 2 - H * 0.17 + i * H * 0.13, H * 0.9, H * 0.08, H * 0.05);
  }
  g.restore();
}
