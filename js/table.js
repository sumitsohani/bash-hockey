// The toy itself: asphalt with its decals, brick walls, chain-link goals, and the red warehouse
// scoreboard. Positions were measured off the photo of the real thing. Everything is procedural.
import * as THREE from '../vendor/three.min.js';
import { FIELD, RODS, SEWER } from './sim.js';
import { drawLCD } from './lcd.js';

const { hx, hz, r: CR, bank, goalHalf: GH, netBack } = FIELD;
const BANK_H = 0.9, WALL_H = 5.2;

let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
function tex(c, { srgb = true, repeat = false } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
const matCache = {};
const std = (color, o = {}) => { // same look = same material, so the pieces can be merged into one draw call
  const plain = !Object.values(o).some(v => v && v.isTexture), key = color + JSON.stringify(plain ? o : 0);
  if (plain && matCache[key]) return matCache[key];
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...o });
  return plain ? (matCache[key] = m) : m;
};

function speckle(g, w, h, n, colors, max = 2) {
  for (let i = 0; i < n; i++) { g.fillStyle = colors[(rnd() * colors.length) | 0]; const s = 0.5 + rnd() * max; g.fillRect(rnd() * w, rnd() * h, s, s); }
}

// ---- asphalt with every decal -----------------------------------------------------------------
function asphaltCanvas() {
  const K = 40, W = 66 * K, H = 46 * K;
  const [c, g] = canvas(W, H);
  const X = x => (x + 33) * K, Z = z => (z + 23) * K;
  g.fillStyle = '#56575c'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 60; i++) { // broad wear patches
    const x = rnd() * W, y = rnd() * H, r = 120 + rnd() * 420, gr = g.createRadialGradient(x, y, 0, x, y, r);
    const l = rnd() > 0.5; gr.addColorStop(0, l ? 'rgba(130,132,138,0.07)' : 'rgba(20,20,24,0.08)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  speckle(g, W, H, 26000, ['rgba(255,255,255,0.055)', 'rgba(0,0,0,0.10)', 'rgba(170,172,180,0.07)'], 3);

  // yellow loading-zone hatching, chipped like the original stickers
  const stripe = (x1, z1, x2, z2, w = 1.05) => {
    const L = Math.hypot(x2 - x1, z2 - z1) * K, a = Math.atan2(z2 - z1, x2 - x1), hw = w * K / 2;
    g.save(); g.translate(X(x1), Z(z1)); g.rotate(a);
    g.beginPath(); g.moveTo(0, -hw);
    for (let u = 0; u <= L; u += 14) g.lineTo(u, -hw + rnd() * 3.5);
    for (let u = L; u >= 0; u -= 14) g.lineTo(u, hw - rnd() * 3.5);
    g.closePath(); g.clip();
    g.fillStyle = '#f3cd1f'; g.fillRect(-9, -hw, L + 18, 2 * hw);
    g.fillStyle = 'rgba(190,140,0,0.35)'; g.fillRect(-9, hw * 0.55, L + 18, hw);
    g.strokeStyle = '#2a2a2c';
    for (let u = 0; u < L; u += 26) { // cracks
      if (rnd() < 0.35) continue;
      g.lineWidth = 0.8 + rnd() * 2.4; g.beginPath();
      let px = u, py = (rnd() - 0.5) * 2 * hw; g.moveTo(px, py);
      for (let k = 0; k < 3; k++) { px += rnd() * 24; py += (rnd() - 0.5) * hw * 1.1; g.lineTo(px, py); } g.stroke();
    }
    speckle(g, L, hw, (L / 5) | 0, ['rgba(40,40,42,0.55)'], 4);
    g.save(); g.translate(0, -hw); speckle(g, L, hw, (L / 5) | 0, ['rgba(40,40,42,0.5)'], 4); g.restore();
    g.restore();
  };
  const VX = 9;
  for (const s of [-1, 1]) {
    stripe(s * VX, -23, s * VX, -16.2); stripe(s * VX, -12.8, s * VX, -2.3);
    stripe(s * VX, 2.3, s * VX, 12.8); stripe(s * VX, 16.2, s * VX, 23);
  }
  for (const c0 of [-28, -18.7, -9.35, 0, 9.35, 18.7, 28]) { // z = c0 - x
    let a = -VX + 0.9, b = VX - 0.9;
    a = Math.max(a, c0 - 22.9); b = Math.min(b, c0 + 22.9);
    if (b - a < 0.8) continue;
    if (c0 === 0) { stripe(a, -a, -4.3, 4.3); stripe(4.3, -4.3, b, -b); } else stripe(a, c0 - a, b, c0 - b);
  }
  // seam between the two moulded halves
  g.fillStyle = 'rgba(15,15,18,0.55)'; g.fillRect(X(0) - 1.5, 0, 3, H);

  // storm drains
  const drain = (cx, cz) => {
    const w = 9.6 * K, h = 6 * K, x = X(cx) - w / 2, y = Z(cz) - h / 2, b = 1.05 * K;
    g.fillStyle = '#9fa1a3'; g.fillRect(x, y, w, h);
    g.strokeStyle = '#7c7e81'; g.lineWidth = 3; for (const [ax, ay, bx, by] of [[x, y, x + b, y + b], [x + w, y, x + w - b, y + b], [x, y + h, x + b, y + h - b], [x + w, y + h, x + w - b, y + h - b]]) { g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); }
    g.save(); g.beginPath(); g.rect(x + b, y + b, w - 2 * b, h - 2 * b); g.clip();
    g.fillStyle = '#17171a'; g.fillRect(x, y, w, h);
    g.strokeStyle = '#8f9194'; g.lineWidth = 6;
    const cw = 30, ch = 34;
    for (let yy = y + b - ch; yy < y + h; yy += ch) { // wavy steel grating
      g.beginPath();
      for (let xx = x, i = 0; xx < x + w + cw; xx += cw / 2, i++) g[i ? 'lineTo' : 'moveTo'](xx, yy + (i % 2 ? ch * 0.36 : -ch * 0.12));
      g.stroke();
    }
    g.lineWidth = 3; for (let xx = x; xx < x + w; xx += cw) { g.beginPath(); g.moveTo(xx, y); g.lineTo(xx, y + h); g.stroke(); }
    g.restore();
    g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 3; g.strokeRect(x + b, y + b, w - 2 * b, h - 2 * b); g.strokeRect(x, y, w, h);
  };
  drain(-20.3, -10.7); drain(20.3, 10.7);

  // squashed bubble-gum spots
  for (const [x, z] of [[-13.4, 8.6], [13.4, -8.6]]) {
    g.save(); g.translate(X(x), Z(z)); g.beginPath();
    for (let a = 0; a < 6.28; a += 0.35) { const r = (1.05 + rnd() * 0.2) * K; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.closePath(); g.fillStyle = '#dba596'; g.fill(); g.clip();
    speckle(g, 1, 1, 1, ['#000']); g.translate(-50, -50); speckle(g, 100, 100, 130, ['#c46a5e', '#f0c7ba', '#a9574d'], 8);
    g.translate(50, 50); g.fillStyle = '#4b2f2c'; g.beginPath(); g.arc(0, 0, 5, 0, 7); g.fill(); g.restore();
  }

  // centre decal
  g.save(); g.translate(X(0), Z(0));
  const R = 4.55 * K;
  g.beginPath(); g.arc(0, 0, R, 0, 7); g.fillStyle = '#d9241e'; g.fill();
  g.beginPath(); g.arc(0, 0, R * 0.87, 0, 7); g.fillStyle = '#2b2b33'; g.fill(); g.clip();
  for (let i = 0; i < 190; i++) {
    const x = (rnd() - 0.5) * 2 * R, y = (rnd() - 0.5) * 2 * R;
    g.fillStyle = y < x * -0.3 ? ['#e02a7e', '#c81f6b', '#ff5fa2'][i % 3] : ['#1aa6a6', '#128a93', '#e02a7e'][i % 3];
    g.save(); g.translate(x, y); g.rotate(rnd() * 6); g.fillRect(-4 - rnd() * 16, -3, 8 + rnd() * 34, 5 + rnd() * 7); g.restore();
  }
  g.rotate(-0.1); g.font = `${R * 0.9}px Bangers`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.transform(1, 0, -0.18, 1, 0, 0); g.lineJoin = 'round';
  g.strokeStyle = '#141416'; g.lineWidth = 24; g.strokeText('NERF', 0, 8); g.fillStyle = '#ffe600'; g.fillText('NERF', 0, 8);
  g.restore();

  // scuffs over everything
  for (let i = 0; i < 90; i++) {
    g.strokeStyle = `rgba(${rnd() > 0.5 ? '210,210,215' : '20,20,22'},${0.05 + rnd() * 0.12})`; g.lineWidth = 0.8 + rnd() * 1.6; g.beginPath();
    const x = rnd() * W, y = rnd() * H, a = rnd() * 6.28, l = 20 + rnd() * 150; g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + 10, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }

  // rod slots
  g.lineCap = 'round';
  const slot = pts => {
    for (const [w, col] of [[1.0 * K, 'rgba(120,122,128,0.5)'], [0.84 * K, '#08080a']]) { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](X(p[0]), Z(p[1]))); g.stroke(); }
  };
  for (const s of [1, -1]) for (const rod of RODS) {
    if (rod.goalie) slot([[s * rod.x, rod.min - 2.4], [s * rod.x, rod.max + 2.4]]);
    else slot([[s * (rod.min - 0.3), s * rod.lane], [s * (rod.max + 0.3), s * rod.lane]]);
  }
  return c;
}

// Outline of the rounded asphalt grown by d, as [x,z] points; includes the goal-mouth corners.
function outline(d) {
  const R = CR + d, cx = hx - CR, cz = hz - CR, p = [];
  const arc = (sx, sz, a0) => { for (let i = 0; i <= 12; i++) { const a = a0 + (Math.PI / 2) * i / 12; p.push([sx * cx + R * Math.cos(a), sz * cz + R * Math.sin(a)]); } };
  p.push([hx + d, -GH], [hx + d, GH]); arc(1, 1, 0); arc(-1, 1, Math.PI / 2);
  p.push([-hx - d, GH], [-hx - d, -GH]); arc(-1, -1, Math.PI); arc(1, -1, Math.PI * 1.5);
  return p;
}

function brickTex(base, line, { bw = 128, bh = 64, n = 4, vary = 0.05 } = {}) {
  const W = bw * n, H = bh * n * 2, [c, g] = canvas(W, H), [b, q] = canvas(W, H);
  g.fillStyle = base; g.fillRect(0, 0, W, H); q.fillStyle = '#fff'; q.fillRect(0, 0, W, H);
  for (let y = 0; y < n * 2; y++) for (let x = -1; x <= n; x++) {
    const ox = x * bw + (y % 2 ? bw / 2 : 0), oy = y * bh, v = (rnd() - 0.5) * vary * 2;
    g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`; g.fillRect(ox, oy, bw, bh);
    g.strokeStyle = line; g.lineWidth = 4; g.strokeRect(ox, oy, bw, bh);
    q.strokeStyle = '#000'; q.lineWidth = 6; q.strokeRect(ox, oy, bw, bh);
  }
  return { map: tex(c, { repeat: true }), bumpMap: tex(b, { srgb: false, repeat: true }), bumpScale: 1.5 };
}

// Project texture coordinates from position so bricks stay the same size on any shape.
function triUV(geo, sx, sy) {
  const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, uv = new Float32Array(p.count * 2);
  g.computeVertexNormals();
  const n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const u = ay > ax && ay > az ? p.getX(i) : ax > az * 1.2 ? p.getZ(i) : p.getX(i), v = ay > ax && ay > az ? p.getZ(i) : p.getY(i);
    uv[i * 2] = u / sx; uv[i * 2 + 1] = v / sy;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

// Hundreds of little solids become one mesh per material.
function mergeStatic(root) {
  root.updateMatrixWorld(true);
  const groups = new Map(), drop = [];
  root.traverse(m => {
    if (!m.isMesh || Array.isArray(m.material)) return;
    let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    g.applyMatrix4(m.matrixWorld);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    for (const k in g.attributes) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    g.clearGroups();
    const key = m.material.uuid + m.castShadow;
    if (!groups.has(key)) groups.set(key, { mat: m.material, cast: m.castShadow, geos: [] });
    groups.get(key).geos.push(g); drop.push(m);
  });
  drop.forEach(m => m.removeFromParent());
  for (const { mat, cast, geos } of groups.values()) {
    const m = new THREE.Mesh(THREE.mergeGeometries(geos), mat); m.castShadow = cast; m.receiveShadow = true; root.add(m);
  }
}

export function buildTable() {
  const root = new THREE.Group();
  const add = (geo, mat, x = 0, y = 0, z = 0, parent = root) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m; };
  const box = (w, h, d, mat, x, y, z, parent) => add(new THREE.RoundedBoxGeometry(w, h, d, 2, Math.min(0.18, w * 0.4, h * 0.4, d * 0.4)), mat, x, y, z, parent);

  const beige = std(0xa59f86, { roughness: 0.62 });
  const beigeBrick = std(0xffffff, { roughness: 0.62, ...brickTex('#a19b80', 'rgba(70,64,46,0.55)', { bw: 256, bh: 64, n: 2, vary: 0.035 }) });
  const darkBrick = std(0xffffff, { roughness: 0.7, ...brickTex('#5b564f', 'rgba(20,17,14,0.75)', { bw: 192, bh: 64, n: 3, vary: 0.06 }) });
  const brick = (w, h, d, mat, x, y, z, parent) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return add(triUV(g, 9, 9), mat, 0, 0, 0, parent); };

  // --- playing surface
  const inner = outline(0), outer = outline(bank);
  const shape = new THREE.Shape(inner.map(p => new THREE.Vector2(p[0], -p[1])));
  const sg = new THREE.ShapeGeometry(shape), pos = sg.attributes.position, uv = sg.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + 33) / 66, (pos.getY(i) + 23) / 46);
  sg.rotateX(-Math.PI / 2);
  const field = add(sg, new THREE.MeshStandardMaterial({ map: tex(asphaltCanvas()), roughness: 0.55, metalness: 0.0 }));
  field.castShadow = false;
  { // curb: a sloped ring, open at the goal mouths
    const v = [], n = inner.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, a = inner[i], b = inner[j], c = outer[i], d = outer[j];
      if (Math.abs(a[0]) === hx && Math.abs(b[0]) === hx && Math.abs(a[1]) === GH && Math.abs(b[1]) === GH) continue;
      v.push(a[0], 0, a[1], b[0], 0, b[1], c[0], BANK_H, c[1], b[0], 0, b[1], d[0], BANK_H, d[1], c[0], BANK_H, c[1]);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals();
    const m = beige.clone(); m.side = THREE.DoubleSide; add(g, m).castShadow = false;
  }
  { // flat ledge that fills the corners behind the curb
    const s = new THREE.Shape([[-42, -28], [42, -28], [42, 28], [-42, 28]].map(p => new THREE.Vector2(...p))), h = [];
    for (const p of outer) {
      const m = Math.abs(p[0]) === hx + bank && Math.abs(p[1]) === GH;
      if (m && (p[0] > 0) === (p[1] < 0)) h.push([p[0], p[1]], [Math.sign(p[0]) * 41.6, p[1]]);
      else if (m) h.push([Math.sign(p[0]) * 41.6, p[1]], [p[0], p[1]]); else h.push(p);
    }
    s.holes.push(new THREE.Path(h.map(p => new THREE.Vector2(p[0], -p[1]))));
    const g = new THREE.ShapeGeometry(s); g.rotateX(-Math.PI / 2); add(g, beige, 0, BANK_H, 0).castShadow = false;
  }
  for (const s of [-1, 1]) { // floor and rear of the goal alcoves
    const f = add(new THREE.PlaneGeometry(9.2, GH * 2), std(0x3d3e42), s * 37.5, 0.0, 0); f.rotation.x = -Math.PI / 2; f.castShadow = false;
    for (const k of [-1, 1]) add(new THREE.BoxGeometry(5.6, BANK_H, 0.1), beige, s * 38.8, BANK_H / 2, k * GH);
    add(new THREE.BoxGeometry(0.1, BANK_H + 0.4, GH * 2), std(0x2c2d30), s * 41.6, BANK_H / 2, 0);
  }

  // --- walls. Inner faces beige brick, outer faces dark brick, smooth coping on top.
  const wall = (x0, x1, z0, z1) => {
    const w = x1 - x0, d = z1 - z0, x = (x0 + x1) / 2, z = (z0 + z1) / 2, along = w > d;
    brick(along ? w : d * 0.5, WALL_H, along ? d * 0.5 : d, beigeBrick, along ? x : x - Math.sign(x) * w * 0.25, WALL_H / 2, along ? z - Math.sign(z) * d * 0.25 : z);
    brick(along ? w + 0.02 : w * 0.5, WALL_H + 8.5, along ? d * 0.5 : d + 0.02, darkBrick, along ? x : x + Math.sign(x) * w * 0.25, (WALL_H - 8.5) / 2, along ? z + Math.sign(z) * d * 0.25 : z);
    box(w + 0.35, 0.55, d + 0.35, beige, x, WALL_H + 0.2, z);
  };
  const T = 2.4, wx = hx + bank, wz = hz + bank;
  wall(-42, -15.3, -wz - T, -wz); wall(13.9, 42, -wz - T, -wz); // back, either side of the building
  wall(-42, -13.4, wz, wz + T); wall(13.4, 42, wz, wz + T); // front, with a battered gap in the middle
  for (const s of [-1, 1]) for (const k of [-1, 1]) {
    const a = s > 0 ? [wx, wx + T] : [-wx - T, -wx], b = k > 0 ? [GH + 0.6, wz] : [-wz, -GH - 0.6];
    wall(a[0], a[1], b[0], b[1]);
  }
  brick(84, 8.3, 57, darkBrick, 0, -4.4, 0);         // tub
  box(86.5, 1.6, 59.5, std(0x3b3834), 0, -8.4, 0);   // foot
  // the gap: low lip, tapered brick stumps, and the return hole
  brick(26.8, 1.7, T, beigeBrick, 0, 0.85, wz + T / 2);
  brick(26.8, 10.2, 0.3, darkBrick, 0, -3.4, wz + T + 0.02);
  for (const x of [-10.1, -5.2, 5.2, 10.1]) {
    const g = new THREE.CylinderGeometry(1.15, 1.75, 4.6, 4, 1); g.rotateY(Math.PI / 4); g.scale(1, 1, 0.8);
    add(triUV(g, 9, 9), beigeBrick, x, 3.5, wz + T / 2);
  }
  for (const s of [-1, 1]) { // the sewers: a grey half-moon let into the curb, with an open slot at the back
    const [c, g] = canvas(768, 256), k = 768 / 12; g.beginPath(); g.ellipse(384, 0, 5.8 * k, 246, 0, 0, Math.PI); g.fillStyle = '#4b4e53'; g.fill(); g.clip();
    g.strokeStyle = 'rgba(20,20,24,.6)'; g.lineWidth = 5; for (const x of [-4.6, -3.7, -2.8, 2.8, 3.7, 4.6]) { g.beginPath(); g.moveTo(384 + x * k, 0); g.lineTo(384 + x * k, 256); g.stroke(); }
    g.fillStyle = '#050506'; g.fillRect(384 - SEWER * k, 0, 2 * SEWER * k, 150); g.strokeStyle = '#85888c'; g.lineWidth = 7; g.strokeRect(384 - SEWER * k, -8, 2 * SEWER * k, 158);
    for (const x of [-3.25, 3.25]) { g.fillStyle = '#0a0a0c'; g.beginPath(); g.roundRect(384 + x * k - 14, 22, 28, 88, 14); g.fill(); }
    const L = Math.hypot(bank, BANK_H), geo = new THREE.PlaneGeometry(12, L); geo.rotateX(-Math.PI / 2 + Math.atan2(BANK_H, bank)); geo.rotateY(s > 0 ? Math.PI : 0); // v = 1 (canvas top) at the wall
    const m = add(geo, new THREE.MeshStandardMaterial({ map: tex(c), transparent: true, roughness: 0.6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }), 0, BANK_H / 2 + 0.04, s * (hz + bank / 2)); m.castShadow = false;
  }
  { const h = add(new THREE.CylinderGeometry(0.85, 0.85, 0.12, 24), std(0x0a0a0b), 0, 0.6, wz + T + 0.2); h.rotation.x = Math.PI / 2; }

  // --- stickers
  const sticker = (w, h, draw, x, y, z, ry = 0, scale = 60) => {
    const [c, g] = canvas(w * scale, h * scale); draw(g, w * scale, h * scale);
    const m = add(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.35, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 }), x, y, z);
    m.rotation.y = ry; m.castShadow = false; return m;
  };
  const tag = (bg, word, c1, c2, sub) => (g, W, H) => {
    g.fillStyle = bg; g.beginPath(); g.moveTo(W * .02, H * .1);
    for (let i = 0; i <= 14; i++) g.lineTo(W * (.02 + .96 * i / 14), H * (.02 + rnd() * .09));
    for (let i = 14; i >= 0; i--) g.lineTo(W * (.02 + .96 * i / 14), H * (.98 - rnd() * .09));
    g.closePath(); g.fill(); g.save(); g.clip();
    for (let i = 0; i < 26; i++) { g.fillStyle = [c1, c2, '#f7d21e', '#111'][i % 4]; g.globalAlpha = 0.5; g.beginPath(); g.arc(rnd() * W, rnd() * H, 2 + rnd() * H * .1, 0, 7); g.fill(); }
    g.globalAlpha = 1; g.translate(W / 2, H * .5); g.rotate(-0.06); g.transform(1, 0, -.2, 1, 0, 0);
    let f = H * .78; g.font = `${f}px Bangers`; const tw = g.measureText(word).width; if (tw > W * .84) f *= W * .84 / tw;
    g.font = `${f}px Bangers`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.strokeStyle = '#0c0c12'; g.lineWidth = f * .2; g.strokeText(word, f * .05, f * .08);
    const gr = g.createLinearGradient(0, -f / 2, 0, f / 2); gr.addColorStop(0, c1); gr.addColorStop(1, c2);
    g.fillStyle = gr; g.fillText(word, 0, 0); g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = f * .02; g.strokeText(word, 0, 0);
    if (sub) { g.font = `${f * .3}px "Permanent Marker"`; g.fillStyle = '#fff'; g.fillText(sub, 0, f * .62); }
    g.restore();
  };
  sticker(12.5, 3.7, tag('#a8202c', 'CROWS', '#7fd0ff', '#1f58d8'), -24, 3.1, -wz + 0.05);
  sticker(13.5, 3.7, tag('#3b1f58', 'YARD DOGS', '#54f0d4', '#0b8f8a'), 24.5, 3.1, -wz + 0.05);
  sticker(9.5, 3.7, tag('#7e1a1a', 'BACK OFF!', '#ffb02e', '#f0521f'), wx - 0.05, 3.1, 17.4, -Math.PI / 2);
  sticker(9.5, 3.7, tag('#13434d', 'NO MERCY', '#ff7cc0', '#d6237e'), -wx + 0.05, 3.1, -17.4, Math.PI / 2);
  sticker(8.5, 3.6, tag('#5a4a12', 'SK8', '#fff36b', '#ff8a1f'), wx - 0.05, 3.1, -16.5, -Math.PI / 2);
  sticker(8.5, 3.6, tag('#262a66', 'CAW!', '#d6b6ff', '#7a3df0'), -wx + 0.05, 3.1, 16.5, Math.PI / 2);
  const plaque = (g, W, H) => {
    g.fillStyle = '#4a4a4c'; g.fillRect(0, 0, W, H); g.strokeStyle = '#8b8b8d'; g.lineWidth = 6; g.strokeRect(3, 3, W - 6, H - 6);
    g.textBaseline = 'middle'; g.lineJoin = 'round'; g.font = `${H * .22}px Bangers`; g.fillStyle = '#e9d94a'; g.fillText('NERF', W * .05, H * .16);
    g.save(); g.translate(W * .1, H * .47); g.transform(1, -.04, -.22, 1, 0, 0); g.font = `${H * .64}px Bangers`;
    [...'BASH'].forEach((ch, i) => { const x = W * (.03 + i * .125); g.strokeStyle = '#e9e9ea'; g.lineWidth = 16; g.strokeText(ch, x, 0); g.strokeStyle = '#111'; g.lineWidth = 11; g.strokeText(ch, x, 0); g.fillStyle = ['#e23b2e', '#2fae5a', '#f39a1e', '#d6338f'][i]; g.fillText(ch, x, 0); });
    g.font = `${H * .2}px "Permanent Marker"`; g.fillStyle = '#fff'; g.fillText('HOCKEY', W * .55, -H * .02, W * .3); g.restore();
    g.font = `${H * .17}px "Permanent Marker"`; g.fillStyle = '#ecd63e'; g.fillText('Back Alley Street Hockey', W * .06, H * .86);
  };
  sticker(21, 6.2, plaque, 27.5, -0.6, wz + T + 0.08);

  // --- the red warehouse scoreboard
  const B = new THREE.Group(); B.position.set(-0.6, 0, -wz - 0.2); root.add(B);
  const red = std(0xc9252b, { roughness: 0.42 });
  const redBrick = std(0xffffff, { roughness: 0.42, ...brickTex('#cb272c', 'rgba(105,8,12,0.6)', { bw: 128, bh: 56, n: 4, vary: 0.03 }) });
  const rb = (w, h, d, x, y, z) => brick(w, h, d, redBrick, x, y, z, B), rx = (w, h, d, x, y, z) => box(w, h, d, red, x, y, z, B);
  rb(6.4, 14.3, 4.6, -11.3, 7.15, -2.1); rx(7.1, 0.9, 5.3, -11.3, 14.5, -2.1);       // left wing
  rb(6.4, 18.4, 4.6, 11.1, 9.2, -2.1); rx(7.1, 0.9, 5.3, 11.1, 18.6, -2.1);          // right wing
  rb(3.1, 8.2, 3.1, -10.9, 18.9, -2.2); rx(3.5, 0.8, 3.5, -10.9, 23, -2.2);          // chimneys
  rb(3.1, 7.8, 3.1, 11.0, 22.7, -2.2); rx(3.7, 1.7, 3.7, 11.0, 27, -2.2); rx(3.0, .5, 3.0, 11, 28, -2.2);
  for (const [x, y, s] of [[-13.6, 20.6, -1], [13.7, 24.6, 1]]) { // ball funnels
    const f = add(new THREE.ConeGeometry(1.6, 3.4, 24, 1, true), Object.assign(red.clone(), { side: THREE.DoubleSide }), x, y, -2.2, B); f.rotation.z = s * 2.5;
  }
  { // centre bay: an octagonal front standing proud of the wings, over the loading door
    const bay = pts => { const s = new THREE.Shape(pts.map(p => new THREE.Vector2(...p))); return s; };
    const P = d => [[-8.4 - d, 5], [-8.4 - d, -0.4 - d * .5], [-5.6 - d * .6, -2.7 - d], [5.6 + d * .6, -2.7 - d], [8.4 + d, -0.4 - d * .5], [8.4 + d, 5]];
    const ex = (d, h, y, m) => { const g = new THREE.ExtrudeGeometry(bay(P(d)), { depth: h, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, y, 0); return add(triUV(g, 9, 9), m, 0, 0, 0, B); };
    ex(0, 14.6, 7.2, redBrick); ex(0.45, 0.7, 6.8, red); ex(0.25, 0.4, 7.5, red); ex(0.45, 0.8, 21.6, red);
    rb(16.8, 7.2, 4, 0, 3.6, -2.4);
    for (const x of [-6.2, 6.2]) { add(new THREE.CylinderGeometry(0.62, 0.62, 6.8, 18), red, x, 3.4, 0.4, B); add(new THREE.CylinderGeometry(0.85, 0.85, 0.5, 18), red, x, 0.9, 0.4, B); }
  }
  const FZ = 2.72; // front plane of the bay, in building space
  { // pediment and clock
    const s = new THREE.Shape([[-4.4, 0], [-4.4, 1.0], [-1.6, 2.5], [1.6, 2.5], [4.4, 1.0], [4.4, 0]].map(p => new THREE.Vector2(...p)));
    add(new THREE.ExtrudeGeometry(s, { depth: 1.3, bevelEnabled: true, bevelSize: .15, bevelThickness: .15 }), red, 0, 22.2, FZ - 1.2, B);
    for (const x of [-6.3, 6.3]) { rx(2.7, 1.1, 1.6, x, 22.7, FZ - 0.5); rx(2.1, .6, 1.4, x, 23.5, FZ - .5); }
    const [c, g] = canvas(128, 128); g.fillStyle = '#6d4a2c'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#d9c391'; g.beginPath(); g.arc(64, 64, 58, 0, 7); g.fill(); g.strokeStyle = '#4a2f1a'; g.lineWidth = 5; for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; g.beginPath(); g.moveTo(64 + Math.cos(a) * 44, 64 + Math.sin(a) * 44); g.lineTo(64 + Math.cos(a) * 55, 64 + Math.sin(a) * 55); g.stroke(); } g.lineWidth = 6; g.beginPath(); g.moveTo(64, 64); g.lineTo(64, 28); g.moveTo(64, 64); g.lineTo(88, 76); g.stroke();
    const k = add(new THREE.CylinderGeometry(1.2, 1.2, 0.2, 28), [red, std(0xffffff, { map: tex(c) }), red], 0, 22.6, FZ + 0.6, B); k.rotation.x = Math.PI / 2; k.rotation.y = Math.PI / 2;
    const t = add(new THREE.TorusGeometry(1.25, 0.18, 10, 32), red, 0, 22.6, FZ + 0.66, B); t.castShadow = false;
  }
  // LCD, live
  const [lc, lg] = canvas(640, 176), lt = tex(lc);
  const lcdMat = new THREE.MeshStandardMaterial({ map: lt, emissive: 0xffffff, emissiveMap: lt, emissiveIntensity: 0.28, roughness: 0.18 });
  add(new THREE.PlaneGeometry(8.7, 2.4), lcdMat, 0, 17.6, FZ + 0.06, B).castShadow = false;
  rx(9.5, .35, .5, 0, 18.95, FZ); rx(9.9, .5, .7, 0, 16.1, FZ + .05); rx(9.5, .4, .5, 0, 14.9, FZ); rx(.35, 2.6, .4, -4.55, 17.6, FZ); rx(.35, 2.6, .4, 4.55, 17.6, FZ);
  const lab = sticker(9.4, 0.95, (g, W, H) => { g.textBaseline = 'middle'; g.font = `${H * .74}px "Permanent Marker"`; g.fillStyle = '#f6cf2a'; g.fillText('CROWS', W * .04, H * .5); g.textAlign = 'right'; g.fillText('YARD DOGS', W * .985, H * .5, W * .36); g.textAlign = 'center'; g.font = `${H * .55}px "Permanent Marker"`; g.fillStyle = '#ffd9d9'; g.fillText('TIME', W * .46, H * .5); }, 0, 19.75, FZ + 0.06, 0, 90); B.add(lab);
  // five buttons, speaker, eye, switch
  const btn = sticker(9.6, .5, (g, W, H) => { g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `bold ${H * .52}px Arial Narrow, Arial`; g.fillStyle = '#ffe9e0'; ['ON / OFF', 'START / PERIOD', 'TIME OUT', 'PERIOD LENGTH', 'VOLUME'].forEach((t, i) => g.fillText(t, W * (.1 + i * .2), H / 2, W * .19)); }, 0, 13.95, FZ + .06, 0, 110); B.add(btn);
  for (let i = 0; i < 5; i++) { const x = (i - 2) * 1.92; const t = add(new THREE.TorusGeometry(.62, .16, 10, 24), red, x, 12.9, FZ + .05, B); t.castShadow = false; const k = add(new THREE.CylinderGeometry(.42, .42, .5, 18), std(0x2a1a1c, { roughness: .3 }), x, 12.9, FZ + .1, B); k.rotation.x = Math.PI / 2; }
  { const h = add(new THREE.CylinderGeometry(1.2, 1.2, .1, 28), std(0x070607), 0, 10.1, FZ + .05, B); h.rotation.x = Math.PI / 2; add(new THREE.TorusGeometry(1.45, .34, 12, 32), red, 0, 10.1, FZ + .1, B);
    for (let i = 0; i < 7; i++) box(1.6, .16, .2, std(0x5e1014), -4.4, 9 + i * .36, FZ + .05, B);
    box(1.1, 1.7, .15, std(0x9a9a9e), 5, 10.1, FZ + .05, B); box(.35, 1, .25, std(0x222226), 5, 10.1, FZ + .1, B); }
  // loading door, sidelights, wall lamps, steps
  for (let i = 0; i < 11; i++) box(7.2, .46, .3, std(0xb9c6cf, { roughness: .4 }), 0, 1.75 + i * .47, .25, B);
  rx(8.6, .6, 1.2, 0, 1.05, .5);
  for (const x of [-12.7, 8.3]) { rx(1.8, .4, .9, x, 5.3, .5); const t = add(new THREE.TorusGeometry(.62, .2, 10, 20), red, x, 4.5, .7, B); t.castShadow = false; }
  { const d = new THREE.Shape(); d.moveTo(-.9, 0); d.lineTo(-.9, 1.6); d.absarc(0, 1.6, .9, Math.PI, 0, true); d.lineTo(.9, 0); add(new THREE.ExtrudeGeometry(d, { depth: .2, bevelEnabled: false }), std(0x5b4a78), -9.5, .9, .2, B); }
  const windowTex = who => (g, W, H) => { // arched glass with someone behind it
    g.save(); g.beginPath(); g.moveTo(0, H); g.lineTo(0, W / 2); g.arc(W / 2, W / 2, W / 2, Math.PI, 0); g.lineTo(W, H); g.closePath(); g.clip();
    g.fillStyle = '#7c8b98'; g.fillRect(0, 0, W, H); g.fillStyle = 'rgba(225,235,240,.55)'; for (let i = -3; i < 8; i++) { g.beginPath(); g.moveTo(i * 44, H); g.lineTo(i * 44 + 20, H); g.lineTo(i * 44 + 150, 0); g.lineTo(i * 44 + 130, 0); g.fill(); }
    g.fillStyle = '#4b2ea0'; if (who) { g.beginPath(); g.ellipse(W * .48, H * .85, W * .42, H * .32, 0, 0, 7); g.fill(); g.fillStyle = '#231a3c'; g.beginPath(); g.arc(W * .42, H * .43, W * .19, 0, 7); g.fill(); g.fillStyle = '#f3c93a'; g.beginPath(); g.arc(W * .74, H * .76, W * .08, 0, 7); g.fill(); } else { g.beginPath(); g.ellipse(W * .3, H * .78, W * .16, H * .13, 0, 0, 7); g.fill(); }
    g.restore();
  };
  for (const [x, y, who] of [[-11.3, 7.2, 0], [11.1, 10.9, 1]]) {
    B.add(sticker(3.5, 5.6, windowTex(who), x, y + 2.8, .28, 0, 60));
    rx(5, .55, .9, x, y - .2, .5); rx(.16, 5.4, .25, x, y + 2.7, .3); rx(3.5, .16, .25, x, y + 1.8, .3); rx(3.5, .16, .25, x, y + 3.7, .3);
    const a = add(new THREE.TorusGeometry(2.05, .34, 10, 28, Math.PI), red, x, y + 3.8, .3, B); a.castShadow = false;
    for (const k of [-1, 1]) rx(.42, 3.9, .4, x + k * 1.95, y + 1.9, .3);
  }
  const notice = lines => (g, W, H) => { g.fillStyle = '#e8e5dc'; const r = 26; g.beginPath(); g.moveTo(0, r); g.quadraticCurveTo(r, r, r, 0); g.lineTo(W - r, 0); g.quadraticCurveTo(W - r, r, W, r); g.lineTo(W, H - r); g.quadraticCurveTo(W - r, H - r, W - r, H); g.lineTo(r, H); g.quadraticCurveTo(r, H - r, 0, H - r); g.fill(); g.textAlign = 'center'; g.textBaseline = 'middle'; lines.forEach(([t, c, s], i) => { g.fillStyle = c; g.font = `${s}px Bangers`; g.fillText(t, W / 2, H * (.13 + i * .185), W * .86); }); };
  const nA = sticker(2.7, 5.4, notice([['WAREHOUSE', '#1d1d1f', 36], ['SPACE', '#1d1d1f', 40], ['FOR LEASE', '#c21f26', 38], ['CALL', '#1d1d1f', 28], ['555-BASH', '#1f6a3a', 36]]), -7.05, 17.4, 1.62, -0.69, 60); B.add(nA);
  const nB = sticker(2.7, 5.4, notice([['NO', '#c21f26', 44], ['HOCKEY', '#c21f26', 40], ['IN THE', '#1d1d1f', 32], ['ALLEY', '#1d1d1f', 42], ['OR ELSE', '#1f6a3a', 36]]), 7.05, 17.4, 1.62, 0.69, 60); B.add(nB);
  B.add(sticker(3.6, 5.6, (g, W, H) => { g.fillStyle = '#d13a30'; g.fillRect(0, 0, W, H); for (let i = 0; i < 40; i++) { g.fillStyle = ['#7a1f5c', '#f0c51f', '#e8742a', '#f4ead9'][i % 4]; g.globalAlpha = .6; g.fillRect(rnd() * W, (i % 2 ? .6 + rnd() * .4 : rnd()) * H, 6 + rnd() * 34, 5 + rnd() * 12); } g.globalAlpha = 1; g.fillStyle = '#121014'; g.font = `${H * .3}px "Permanent Marker"`; g.save(); g.translate(W * .08, H * .5); g.rotate(-.2); g.fillText('fly', 0, 0); g.restore(); g.strokeStyle = '#f7efe0'; g.lineWidth = 9; g.beginPath(); g.moveTo(W * .5, H * .15); g.quadraticCurveTo(W * .95, H * .2, W * .7, H * .55); g.stroke(); g.fillStyle = '#ffd92e'; g.font = `${H * .15}px Bangers`; g.fillText('RAMP IT UP', W * .06, H * .88, W * .88); }, 11.1, 3.9, .3));

  // --- alley furniture
  const iron = std(0x1d1e22, { roughness: .45, metalness: .3 }), glow = std(0xffe6a8, { emissive: 0xffc765, emissiveIntensity: 1.6 });
  for (const s of [-1, 1]) { // street lamps on the back wall
    const g = new THREE.Group(); g.position.set(s * 17.6, WALL_H + .4, -wz - 1.1); root.add(g);
    add(new THREE.CylinderGeometry(.22, .3, 9, 12), iron, 0, 4.5, 0, g); add(new THREE.CylinderGeometry(.5, .75, .9, 14), iron, 0, .45, 0, g);
    const arm = add(new THREE.CylinderGeometry(.13, .13, 2.8, 8), iron, 0, 7.1, 0, g); arm.rotation.z = Math.PI / 2;
    for (const k of [-1, 1]) add(new THREE.SphereGeometry(.26, 10, 8), iron, k * 1.4, 7.1, 0, g);
    const l = add(new THREE.CylinderGeometry(.72, .5, 1.3, 12), glow, 0, 9.6, 0, g); l.castShadow = false; add(new THREE.ConeGeometry(1.0, .7, 12), iron, 0, 10.6, 0, g);
    for (let i = 0; i < 7; i++) { const c = add(new THREE.TorusGeometry(.42, .15, 7, 14), std(0x3a3c40), s * (-1 - i * .28), .3, .5, g); c.rotation.y = Math.PI / 2; } // coiled hose
  }
  const blue = std(0x5d7f95, { roughness: .5 });
  const rail = (len, h, bars, x, z, ry) => { const g = new THREE.Group(); g.position.set(x, WALL_H + .4, z); g.rotation.y = ry; root.add(g); for (let i = 0; i <= bars; i++) add(new THREE.CylinderGeometry(.16, .16, h, 8), blue, -len / 2 + len * i / bars, h / 2, 0, g); for (const y of [.35, h]) { const r = add(new THREE.CylinderGeometry(.24, .24, len + .5, 10), blue, 0, y, 0, g); r.rotation.z = Math.PI / 2; } };
  rail(13, 5.2, 7, -37.2, -19, Math.PI / 2); rail(13, 5.2, 7, 37.2, -19, Math.PI / 2);
  rail(8, 4.6, 5, -37.2, 21, Math.PI / 2); rail(8, 4.6, 5, 37.2, 21, Math.PI / 2);
  { // little arched gate in the back wall
    const g = new THREE.Group(); g.position.set(33.6, 1, -wz + .15); root.add(g); for (let i = -2; i <= 2; i++) add(new THREE.CylinderGeometry(.14, .14, 6 - Math.abs(i) * .5, 8), blue, i * .75, 3, 0, g);
    const a = add(new THREE.TorusGeometry(1.7, .26, 8, 20, Math.PI), blue, 0, 5, 0, g); a.scale.y = .7; }
  { // hydrant in the gap in the front wall; trash cans up on the ledge
    const h = new THREE.Group(); h.position.set(0, 1.7, wz + T / 2); root.add(h); const hr = std(0xe0a81c, { roughness: .4 });
    add(new THREE.CylinderGeometry(.75, .9, 2.6, 18), hr, 0, 1.3, 0, h); add(new THREE.SphereGeometry(.78, 18, 10, 0, 7, 0, 1.6), hr, 0, 2.6, 0, h); add(new THREE.CylinderGeometry(1.05, 1.05, .35, 18), hr, 0, .2, 0, h); add(new THREE.CylinderGeometry(.92, .92, .28, 18), hr, 0, 2.45, 0, h); add(new THREE.CylinderGeometry(.2, .2, .5, 6), hr, 0, 3.5, 0, h);
    for (const k of [-1, 1]) { const n = add(new THREE.CylinderGeometry(.34, .34, .5, 12), std(0x9a1f1f), k * .85, 1.7, 0, h); n.rotation.z = Math.PI / 2; }
    for (const [x, z] of [[32.8, -22.8], [32.4, 22.9]]) { const c = new THREE.Group(); c.position.set(x, BANK_H, z); root.add(c); const m = std(0x8d9398, { metalness: .6, roughness: .4 }); add(new THREE.CylinderGeometry(1.25, 1.05, 3, 20), m, 0, 1.5, 0, c); for (const y of [.7, 1.5, 2.3]) add(new THREE.TorusGeometry(1.2, .07, 6, 24), m, 0, y, 0, c).rotation.x = Math.PI / 2; add(new THREE.CylinderGeometry(1.35, 1.4, .25, 20), m, .1, 3.15, 0, c).rotation.z = .08; }
  }

  // --- goals: silver tube frames, chain-link mesh
  const [mc, mg] = canvas(256, 256); mg.clearRect(0, 0, 256, 256); mg.strokeStyle = '#a9adb2'; mg.lineWidth = 9; for (let i = -4; i <= 8; i++) { mg.beginPath(); mg.moveTo(i * 64, 0); mg.lineTo(i * 64 + 256, 256); mg.moveTo(i * 64 + 256, 0); mg.lineTo(i * 64, 256); mg.stroke(); }
  const link = new THREE.MeshStandardMaterial({ map: tex(mc, { repeat: true }), transparent: true, alphaTest: .35, side: THREE.DoubleSide, roughness: .5, metalness: .3 });
  const steel = std(0x9b9fa5, { roughness: .4, metalness: .35 });
  const nets = [];
  for (const s of [-1, 1]) {
    const net = link.clone(); nets.push(net);
    const g = new THREE.Group(); root.add(g); const x0 = s * (hx + .4), xt = s * (hx + 4.6), xb = s * (netBack + .2), h = 10.4, hb = 7.2;
    const tube = (a, b, r = .4) => { const A = new THREE.Vector3(...a), D = new THREE.Vector3(...b).sub(A), L = D.length(); const m = add(new THREE.CylinderGeometry(r, r, L, 12), steel, 0, 0, 0, g); m.position.copy(A).addScaledVector(D, .5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), D.normalize()); for (const p of [a, b]) add(new THREE.SphereGeometry(r, 10, 8), steel, ...p, g); };
    const quad = (a, b, c, d) => { const geo = new THREE.BufferGeometry(); const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 4.4, M = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]) / 4.4; geo.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, L, 0, L, M, 0, 0, L, M, 0, M], 2)); geo.computeVertexNormals(); const m = add(geo, net, 0, 0, 0, g); m.castShadow = false; };
    for (const k of [-1, 1]) {
      const z = k * GH; tube([x0, 0, z], [x0, h, z], .45); tube([x0, h, z], [xt, h, z]); tube([xt, h, z], [xb, hb, z]); tube([xb, hb, z], [xb, 0, z]); tube([x0, .4, z], [xb, .4, z], .3);
      quad([x0, 0, z], [xt, 0, z], [xt, h, z], [x0, h, z]); quad([xt, 0, z], [xb, 0, z], [xb, hb, z], [xt, h, z]);
    }
    tube([x0, h, -GH], [x0, h, GH], .45); tube([xb, hb, -GH], [xb, hb, GH]); tube([xt, h, -GH], [xt, h, GH], .3);
    quad([x0, h, -GH], [x0, h, GH], [xt, h, GH], [xt, h, -GH]); quad([xt, h, -GH], [xt, h, GH], [xb, hb, GH], [xb, hb, -GH]); quad([xb, 0, -GH], [xb, 0, GH], [xb, hb, GH], [xb, hb, -GH]);
  }

  // --- bedroom carpet, straight out of a mid-90s arcade
  {
    const [c, g] = canvas(1024, 1024); g.fillStyle = '#1d1d30'; g.fillRect(0, 0, 1024, 1024);
    const cols = ['#c2418f', '#2f9fa0', '#d1a531', '#6a4bc4', '#c9562f'];
    for (let i = 0; i < 70; i++) { const x = rnd() * 1024, y = rnd() * 1024, t = (rnd() * 4) | 0, q = cols[(rnd() * 5) | 0]; for (const ox of [-1024, 0, 1024]) for (const oy of [-1024, 0, 1024]) { g.save(); g.translate(x + ox, y + oy); g.rotate(i * 1.7); g.strokeStyle = g.fillStyle = q; g.globalAlpha = .3; g.lineWidth = 9; g.lineCap = 'round'; g.beginPath(); if (t === 0) { for (let u = -40; u <= 40; u += 4) g.lineTo(u, Math.sin(u * .16) * 12); g.stroke(); } else if (t === 1) { g.moveTo(-20, 16); g.lineTo(0, -20); g.lineTo(20, 16); g.closePath(); g.stroke(); } else if (t === 2) { g.arc(0, 0, 13, 0, 7); g.fill(); } else { g.moveTo(-24, -10); g.lineTo(-8, 10); g.lineTo(8, -10); g.lineTo(24, 10); g.stroke(); } g.restore(); } }
    speckle(g, 1024, 1024, 60000, ['rgba(0,0,0,.28)', 'rgba(255,255,255,.07)'], 3);
    const t = tex(c, { repeat: true }); t.repeat.set(7, 7);
    const f = add(new THREE.PlaneGeometry(700, 700), std(0xffffff, { map: t, roughness: .95 }), 0, -9.3, 0); f.rotation.x = -Math.PI / 2; f.castShadow = false;
  }

  mergeStatic(root);
  let last = '';
  return {
    root, nets, bankHeight: (x, z) => {
      const ax = Math.abs(x), az = Math.abs(z); if (ax > hx && az < GH) return 0;
      const qx = ax - (hx - CR), qz = az - (hz - CR), d = qx > 0 && qz > 0 ? Math.hypot(qx, qz) - CR : Math.max(qx, qz) - CR;
      return Math.max(0, Math.min(1, d / bank)) * BANK_H;
    },
    setBoard(v) { const k = JSON.stringify(v); if (k === last) return false; last = k; drawLCD(lg, 640, 176, v); lt.needsUpdate = true; return true; },
  };
}
