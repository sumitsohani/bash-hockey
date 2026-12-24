// All the noises of the table, synthesised in code (no samples).
//
// Two families, because the toy had two sources of sound:
//   table  real plastic and steel in the room: struck objects as sums of decaying modes plus a click,
//          rendered for four impact strengths (harder = shorter contact = brighter)
//   toy    the scoreboard's sound chip: rendered at 8 kHz, crushed to about 5.5 bits, then pushed
//          through a tiny resonant speaker
// The render* functions are plain maths returning Float32Array, so Node can check them
// (test/audio-check.mjs). ToySound only plays those buffers and steers four loops.

const TAU = Math.PI * 2;
const CHIP = 8000;        // sound chip sample rate
const STEPS = 23;         // quantiser steps either side of zero, about 5.5 bits
const V_MAX = 340;        // fastest ball, cm/s
const LAYERS = 4, TAKES = 3;
const REPEAT = 0.025;     // identical hits closer than this are one hit
const MAX_VOICES = { table: 14, toy: 4 };

const clamp = (v, lo, hi) => (v > lo ? (v < hi ? v : hi) : lo); // NaN -> lo

function rng(seed) { // repeatable noise source, 0..1
  let x = (seed * 2654435761 + 12345) >>> 0 || 1;
  const next = () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
  for (let i = 0; i < 8; i++) next();
  return next;
}

// In-place filter. For loops the signal is run through twice, so the end joins the start.
function biquad(x, sr, type, f, q = 0.707, db = 0, loop = false) {
  const w = TAU * f / sr, c = Math.cos(w), al = Math.sin(w) / (2 * q), A = 10 ** (db / 40);
  let b0, b1, b2, a0 = 1 + al, a2 = 1 - al;
  if (type === 'lp') { b1 = 1 - c; b0 = b2 = b1 / 2; }
  else if (type === 'hp') { b1 = -1 - c; b0 = b2 = -b1 / 2; }
  else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; }
  else { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a2 = 1 - al / A; } // peak
  b0 /= a0; b1 /= a0; b2 /= a0; a2 /= a0;
  const a1 = -2 * c / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let pass = loop ? 0 : 1; pass < 2; pass++) for (let i = 0; i < x.length; i++) {
    const v = x[i], y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = y;
    if (pass) x[i] = y;
  }
  return x;
}

function normalise(x, peak) {
  let m = 1e-9;
  for (const v of x) m = Math.max(m, Math.abs(v));
  for (let i = 0; i < x.length; i++) x[i] *= peak / m;
  return x;
}

// ---- table sounds -----------------------------------------------------------------------------

// modes: [Hz, decay s, level]; click: [Hz, decay s, level]; contact: seconds the two parts touch
const KITS = {
  stick: { len: 0.13, contact: 0.00022, modes: [[430, 0.018, 0.42], [790, 0.014, 0.45], [1850, 0.010, 0.75], [2950, 0.008, 0.95], [4600, 0.006, 1], [6900, 0.004, 0.8]], click: [5600, 0.0014, 1.8] },
  body: { len: 0.2, contact: 0.0011, modes: [[205, 0.034, 0.9], [335, 0.028, 1], [560, 0.018, 0.7], [930, 0.010, 0.4]], click: [1300, 0.0025, 0.35] },
  wall: { len: 0.32, contact: 0.0004, modes: [[186, 0.050, 0.5], [262, 0.044, 0.65], [392, 0.034, 0.75], [820, 0.016, 0.85], [1480, 0.010, 0.85], [2600, 0.006, 0.7]], click: [2600, 0.0015, 0.9] },
  post: { len: 0.42, contact: 0.00016, modes: [[510, 0.018, 0.4], [1870, 0.075, 0.8], [2930, 0.060, 0.75], [4390, 0.042, 0.6], [6130, 0.028, 0.45], [8270, 0.018, 0.3]], click: [6500, 0.0012, 0.8] },
  clack: { len: 0.2, contact: 0.00025, modes: [[330, 0.022, 0.6], [640, 0.016, 0.6], [1230, 0.020, 0.7], [2680, 0.016, 0.7], [4250, 0.011, 0.5], [5900, 0.007, 0.35]], click: [3800, 0.0018, 0.9] },
  netThud: { contact: 0.0012, modes: [[150, 0.040, 0.8], [232, 0.036, 0.9], [410, 0.026, 0.8], [760, 0.014, 0.6]], click: [1100, 0.004, 0.6] },
  shaft: { contact: 0.0006, modes: [[312, 0.030, 0.9], [545, 0.022, 0.8], [980, 0.012, 0.6], [2050, 0.006, 0.4]], click: [2400, 0.0015, 0.45] },
  board: { contact: 0.0005, modes: [[172, 0.045, 0.8], [243, 0.040, 0.9], [410, 0.028, 0.8], [690, 0.020, 0.7], [1700, 0.010, 0.7], [3300, 0.006, 0.6]], click: [3600, 0.0014, 1] },
  fist: { contact: 0.004, modes: [[66, 0.080, 0.8], [98, 0.070, 1], [150, 0.055, 1], [218, 0.040, 0.9]], click: [300, 0.012, 1] },
};

function strike(out, sr, t, kit, hard, r, gain = 1, tune = 1) {
  const start = Math.round(t * sr), contact = kit.contact * (1.25 - hard);
  for (const [f0, tau, level] of kit.modes) {
    const f = f0 * tune * (0.97 + 0.06 * r()), w = TAU * f / sr;
    if (f > sr * 0.45) continue;
    const dull = 1 / (1 + (2.2 * f * contact) ** 2), d = Math.exp(-1 / (tau * sr));
    const k = 2 * d * Math.cos(w), n = Math.min(out.length - start, Math.ceil(tau * 7 * sr));
    let y1 = 0, y2 = -gain * level * (0.7 + 0.6 * r()) * dull * Math.sin(w) / d;
    for (let i = 0; i < n; i++) { out[start + i] += y1; const y = k * y1 - d * d * y2; y2 = y1; y1 = y; }
  }
  const [cf, ct, cl] = kit.click, n = Math.min(out.length - start, Math.ceil(ct * 8 * sr));
  if (n < 1) return;
  const c = new Float32Array(n), d = Math.exp(-1 / (ct * sr));
  for (let i = 0, e = 1; i < n; i++, e *= d) c[i] = (r() * 2 - 1) * e;
  biquad(c, sr, 'bp', Math.min(cf * tune, sr * 0.4), 0.8);
  for (let i = 0; i < n; i++) out[start + i] += c[i] * cl * gain * (0.25 + 1.5 * hard);
}

export const TABLE = ['stick', 'body', 'wall', 'post', 'net', 'clack', 'bang', 'chimney', 'ballout'];
const FIXED = ['bang', 'chimney', 'ballout']; // same strength every time

// hard 0..1 is the impact strength, take picks a slightly different strike
export function renderTable(name, sr, hard = 0.6, take = 0) {
  const r = rng(TABLE.indexOf(name) * 100 + take + 1), kit = KITS[name];
  const make = s => new Float32Array(Math.ceil(s * sr));
  let o;
  if (name === 'net') { // caught by the plastic back wall, then the ball and the loose goal settle
    o = make(0.6);
    strike(o, sr, 0, KITS.netThud, hard, r);
    for (let t = 0.045, gap = 0.062; t < 0.42; t += gap * (0.6 + 0.8 * r()), gap *= 0.9) strike(o, sr, t, r() < 0.5 ? KITS.clack : KITS.shaft, 0.4, r, 0.8 * Math.exp(-t / 0.22) * (0.5 + r()), 0.8 + 0.4 * r());
  } else if (name === 'bang') { // fist, then figures, rods and ball all jump and rattle
    o = make(0.95);
    strike(o, sr, 0, KITS.fist, 0.8, r, 2.2);
    const loose = [KITS.stick, KITS.clack, KITS.shaft, KITS.body];
    for (let i = 0; i < 46; i++) { const t = 0.018 + 0.6 * r() ** 1.7; strike(o, sr, t, loose[i % 4], 0.3, r, 0.5 * Math.exp(-t / 0.22) * (0.3 + r()), 0.7 + 0.5 * r()); }
  } else if (name === 'chimney') { // falls between the inside walls, faster and faster, and lands
    o = make(1.45);
    strike(o, sr, 0, KITS.clack, 0.5, r, 0.6, 1.15);
    for (let t = 0.13, gap = 0.17; t < 1.2; t += gap * (0.6 + 0.8 * r()), gap = Math.max(0.035, gap * 0.87)) strike(o, sr, t, KITS.shaft, 0.35 + 0.4 * r(), r, 0.45 + 0.55 * r(), 1.3 - 0.4 * t + 0.15 * r());
    strike(o, sr, 1.25, KITS.board, 0.6, r, 1, 0.9);
    biquad(o, sr, 'lp', 3000); // it is inside the building
  } else if (name === 'ballout') { // a drop and three quick bounces
    o = make(0.5);
    [[0, 1], [0.088, 0.55], [0.146, 0.32], [0.184, 0.2], [0.208, 0.12]].forEach(([t, g]) => strike(o, sr, t, KITS.board, 0.35 + 0.4 * g, r, g));
  } else {
    o = make(kit.len);
    strike(o, sr, 0, kit, hard, r);
    if (name === 'clack') strike(o, sr, 0.021 + 0.01 * r(), kit, hard * 0.5, r, 0.35); // the rod bounces off its stop
  }
  biquad(o, sr, 'hp', 35);
  const fade = Math.round(0.01 * sr);
  for (let i = 1; i <= fade; i++) o[o.length - i] *= (i - 1) / fade;
  return normalise(o, 0.9);
}

// ---- toy speaker sounds -------------------------------------------------------------------------

const chip = s => new Float32Array(Math.round(s * CHIP));
const SQUARE = p => (p < 0.5 ? 1 : -1), THIN = p => (p < 0.22 ? 1.3 : -0.5), SAW = p => 1 - 2 * p, SOFT = p => Math.tanh(2.2 * Math.sin(TAU * p));
const note = n => 440 * 2 ** ((n - 69) / 12);

function tone(o, t, dur, f, shape = SQUARE, amp = 1, vib = 0) { // f: Hz, or a function of progress 0..1
  const a = Math.round(t * CHIP), n = Math.round(dur * CHIP);
  for (let i = 0, p = 0; i < n && a + i < o.length; i++) {
    o[a + i] += amp * shape(p) * Math.min(1, i / 24, (n - i) / 24);
    p += (typeof f === 'function' ? f(i / n) : f) * (1 + vib * Math.sin(TAU * 6.5 * i / CHIP)) / CHIP; p -= Math.floor(p);
  }
}

// A throat: buzz and breath through three formants that glide from F[0] to F[1]. f0 is a pitch curve.
function voice(o, r, t, dur, { f0, F, amp = 1, buzz = 1, breath = 0.1, rough = 0, att = 0.015, rel = 0.07 }) {
  const a = Math.round(t * CHIP), n = Math.round(dur * CHIP), c = [], z = [0, 0, 0, 0, 0, 0];
  for (let i = 0, p = 0, am = 1, bend = 1, was = 0; i < n && a + i < o.length; i++) {
    const u = i / n, v = 1 - u;
    if (!(i & 15)) for (let k = 0; k < 3; k++) {
      const f = F[0][k] * v + F[1][k] * u, e = Math.exp(-Math.PI * (70 + f * 0.06) / CHIP);
      c[k * 2] = 2 * e * Math.cos(TAU * f / CHIP); c[k * 2 + 1] = -e * e;
    }
    p += bend * (f0[0] * v * v + 2 * f0[1] * u * v + f0[2] * u * u) / CHIP;
    if (p >= 1) { p -= 1; am = 1 - rough * r(); bend = 1 + (r() - 0.5) * (0.02 + 0.3 * rough); }
    const s = buzz * am * (1 - 2 * p) + breath * (r() * 2 - 1);
    let x = s - 0.75 * was; was = s; // tilts the buzz up, so vowels stay distinct
    for (let k = 0; k < 6; k += 2) { const y = (1 - c[k] - c[k + 1]) * x + c[k] * z[k] + c[k + 1] * z[k + 1]; z[k + 1] = z[k]; z[k] = x = y; }
    o[a + i] += amp * x * Math.min(1, i / (att * CHIP), (n - i) / (rel * CHIP));
  }
}

function hiss(o, r, t, dur, f, q, env) { // band of noise shaped by env(progress)
  const a = Math.round(t * CHIP), x = chip(dur);
  for (let i = 0; i < x.length; i++) x[i] = r() * 2 - 1;
  biquad(x, CHIP, 'bp', f, q);
  for (let i = 0; i < x.length && a + i < o.length; i++) o[a + i] += x[i] * env(i / x.length);
}

const UH = [640, 1190, 2390], AH = [760, 1180, 2500], OO = [330, 880, 2240], EH = [560, 1800, 2500], AW = [560, 860, 2400], EE = [380, 2150, 2900];
const GRUNTS = [
  (o, r) => voice(o, r, 0, 0.27, { f0: [150, 135, 88], F: [UH, [480, 1050, 2300]], rough: 0.25, rel: 0.05 }), // ugh
  (o, r) => { voice(o, r, 0, 0.21, { f0: [205, 190, 118], F: [[460, 950, 2300], OO], rel: 0.06 }); hiss(o, r, 0.17, 0.15, 2100, 0.8, u => 0.28 * (1 - u)); }, // oof
  (o, r) => { voice(o, r, 0, 0.09, { f0: [120, 120, 120], F: [UH, UH], buzz: 0, breath: 0.7, rel: 0.03 }); voice(o, r, 0.06, 0.25, { f0: [118, 125, 182], F: [UH, [540, 1300, 2500]], breath: 0.2 }); }, // hunh?
  (o, r) => voice(o, r, 0, 0.38, { f0: [235, 250, 130], F: [AH, UH], breath: 0.2, rough: 0.15, rel: 0.16 }), // aagh
  (o, r) => voice(o, r, 0, 0.15, { f0: [225, 260, 190], F: [EH, EH], att: 0.006, rel: 0.05 }), // eh!
  (o, r) => voice(o, r, 0, 0.46, { f0: [92, 118, 76], F: [AW, UH], breath: 0.25, rough: 0.7, att: 0.05, rel: 0.12 }), // hrrgh
];

const barks = (list, size) => (o, r) => list.forEach(t => voice(o, r, t, 0.15 + 0.03 * r(), { f0: [300 * size, 690 * size, 260 * size], F: [[480, 1150, 2500], [880, 1450, 2600]], breath: 0.55, rough: 0.45, att: 0.007, rel: 0.09 }));
const caws = list => (o, r) => list.forEach((t, i) => voice(o, r, t, 0.36 - 0.03 * i, { f0: [400, 560, 385], F: [[850, 1500, 2700], [1150, 1720, 2850]], breath: 0.4, rough: 0.75, att: 0.03, rel: 0.12 }));

function goal(o, r) {
  tone(o, 0, 1.1, 208, THIN, 1.1); tone(o, 0, 1.1, 221, SQUARE, 0.7); tone(o, 0, 1.1, 623, SQUARE, 0.35);
  for (let i = 0; i < 14; i++) { // street kids: "yeaaah!"
    const f = 230 + 260 * r(), t = 1.06 + 0.22 * r();
    voice(o, r, t, 1.05 + 0.35 * r(), { f0: [f, f * 1.35, f * 0.9], F: [EE, AH].map(v => v.map(x => x * (1 + 0.2 * r()))), amp: 0.55, breath: 0.35, rough: 0.2, att: 0.12, rel: 0.6 });
  }
  hiss(o, r, 1.08, 1.52, 1500, 0.6, u => 1.3 * Math.min(1, u * 8) * (1 - u) ** 1.2);
  tone(o, 1.5, 0.42, u => 1750 + 750 * Math.sin(Math.PI * Math.min(1, u * 1.3)), SOFT, 0.28); // someone whistles
}

function tune(o, step, notes) { for (const [at, len, n, amp = 0.7, shape = THIN] of notes) tone(o, at * step, len * step - 0.012, note(n), shape, amp, len > 3 ? 0.012 : 0); }

// name: [seconds, one function per variant]
const TOYS = {
  goal: [2.62, goal],
  horn: [1.8, o => { tone(o, 0, 1.8, 147, SAW, 1); tone(o, 0, 1.8, 185, SQUARE, 0.7); tone(o, 0, 1.8, 441, SQUARE, 0.4); }],
  start: [0.92, o => { [660, 880, 1175].forEach((f, i) => tone(o, i * 0.19, 0.12, f)); tone(o, 0.6, 0.32, 233, THIN, 1.1); tone(o, 0.6, 0.32, 247, SQUARE, 0.6); }],
  timeout: [0.42, o => { tone(o, 0, 0.18, 988); tone(o, 0.2, 0.22, 740); }],
  beep: [0.08, o => tone(o, 0, 0.08, 1047)],
  tick: [0.06, o => tone(o, 0, 0.06, 1568)],
  grunt: [0.5, ...GRUNTS],
  bark: [0.75, barks([0], 0.85), barks([0, 0.24], 1), barks([0, 0.2, 0.47], 1.2)],
  caw: [1.4, caws([0, 0.47]), caws([0, 0.44, 0.9])],
  siren: [2.5, o => { tone(o, 0, 2.5, u => (640 + 760 * Math.abs(Math.sin(TAU * u))) * (1.05 - 0.1 / (1 + Math.exp(-14 * (u - 0.5)))), SOFT); for (let i = 0; i < o.length; i++) o[i] *= 0.12 + 0.88 * Math.sin(Math.PI * i / o.length) ** 1.5; }],
  carhorn: [0.62, o => { for (const [t, d] of [[0, 0.15], [0.24, 0.36]]) { tone(o, t, d, 415, SAW); tone(o, t, d, 523, SAW, 0.9); } }],
  win: [1.95, o => {
    tune(o, 0.11, [[0, 1, 69], [1, 1, 74], [2, 1, 76], [3, 2, 78], [5, 1, 76], [6, 1, 78], [7, 2, 81], [9, 1, 83], [10, 1, 81], [11, 6, 86]]);
    tune(o, 0.11, [[0, 3, 62], [3, 2, 66], [5, 2, 67], [7, 2, 69], [9, 2, 67], [11, 1, 74], [12, 1, 78], [13, 1, 81], [14, 3, 78]].map(n => [...n, 0.4, SQUARE]));
  }],
  lose: [1.24, o => { tune(o, 0.17, [[0, 1, 76, 1], [1, 1, 75, 1], [2, 1, 72, 1], [3, 1, 69, 1]]); tone(o, 0.68, 0.55, u => note(65 - 7 * u * u), THIN, 1, 0.02); }],
};
export const TOY = Object.keys(TOYS);
export const variants = name => (TOYS[name] ? TOYS[name].length - 1 : TAKES);

// Chip output -> crushed, held at 8 kHz, through the little speaker -> samples at sr
function speaker(x, sr, peak, loop = false) {
  normalise(x, 1.5);
  for (let i = 0; i < x.length; i++) x[i] = Math.round(Math.tanh(x[i]) * STEPS) / STEPS;
  const o = new Float32Array(Math.ceil(x.length * sr / CHIP) + (loop ? 0 : Math.round(0.03 * sr)));
  for (let i = 0; i < o.length; i++) o[i] = x[Math.floor(i * CHIP / sr)] || 0;
  biquad(o, sr, 'hp', 390, 0.9, 0, loop);
  biquad(o, sr, 'peak', 1250, 2.2, 7, loop);
  biquad(o, sr, 'peak', 2600, 3, 4, loop);
  for (let i = 0; i < o.length; i++) o[i] = Math.tanh(1.1 * o[i]); // cone and amp give up
  for (const q of [0.518, 0.707, 1.93]) biquad(o, sr, 'lp', 3250, q, 0, loop);
  biquad(o, sr, 'hp', 300, 0.707, 0, loop);
  return normalise(o, peak);
}

export function renderToy(name, sr, variant = 0) {
  const [secs, ...makes] = TOYS[name], o = chip(secs), r = rng(TOY.indexOf(name) * 100 + variant + 7);
  makes[variant](o, r);
  let n = o.length;
  while (n > 1 && !o[n - 1]) n--; // variants differ in length
  return speaker(o.subarray(0, n), sr, 0.85);
}

// ---- loops ------------------------------------------------------------------------------------

export const LOOPS = ['roll', 'grate', 'rods', 'street'];
export function renderLoop(name, sr) {
  const r = rng(LOOPS.indexOf(name) + 900);
  if (name === 'street') { // traffic a block away: slow swells of low noise
    const x = chip(6);
    for (let i = 0; i < x.length; i++) x[i] = r() * 2 - 1;
    biquad(x, CHIP, 'lp', 420, 0.707, 0, true); biquad(x, CHIP, 'lp', 900, 0.707, 0, true);
    for (let i = 0; i < x.length; i++) { const u = TAU * i / x.length; x[i] *= 1 + 0.35 * Math.sin(u) + 0.3 * Math.sin(3 * u + 1) + 0.15 * Math.sin(7 * u + 2); }
    return speaker(x, sr, 0.8, true);
  }
  const n = Math.round((name === 'roll' ? 2.5 : 1) * sr), src = new Float32Array(n), o = new Float32Array(n);
  let modes;
  if (name === 'roll') { // steel ball at about 120 cm/s: tiny bumps ringing the hollow board, one wobble per turn
    for (let i = 0; i < n; i++) src[i] = (r() * 2 - 1) * (1 + 0.3 * Math.sin(TAU * 55 * i / n));
    for (let k = 0; k < 900; k++) src[Math.floor(r() * n)] += (r() * 2 - 1) * 6 * r();
    modes = [[190, 3, 1], [330, 3, 1.1], [560, 3, 1], [1050, 2.5, 0.5], [2300, 2, 0.2]];
  } else if (name === 'grate') { // 62 bars a second, no two quite alike
    for (let k = 0; k < 62; k++) src[Math.floor((k + 0.25 * r()) / 62 * n) % n] = 0.6 + 0.4 * r();
    modes = [[620, 8, 0.9], [1450, 14, 1], [2700, 18, 0.7], [4300, 14, 0.3]];
  } else { // steel rod dragging through a plastic bushing: grainy hiss with a slight chatter
    for (let i = 0; i < n; i++) src[i] = (r() * 2 - 1) * (0.55 + 0.45 * Math.sin(TAU * 90 * i / n) * Math.sin(TAU * 7 * i / n));
    modes = [[480, 1.5, 0.5], [1300, 2, 0.8], [2100, 4, 0.7], [3400, 2, 0.4]];
  }
  for (const [f, q, level] of modes) { const b = biquad(src.slice(), sr, 'bp', f, q, 0, true); for (let i = 0; i < n; i++) o[i] += b[i] * level; }
  if (name === 'roll') biquad(o, sr, 'lp', 1900, 0.6, 0, true); // hollow and rumbly, not hissy
  return normalise(o, 0.8);
}

// ---- playing ----------------------------------------------------------------------------------

const LEVEL = {
  stick: 1.15, body: 0.9, wall: 0.95, post: 0.65, net: 1, clack: 0.4, bang: 1.4, chimney: 0.6, ballout: 0.75,
  goal: 0.62, horn: 0.6, start: 0.26, timeout: 0.24, beep: 0.18, tick: 0.18, grunt: 0.27, bark: 0.3, caw: 0.26, siren: 0.2, carhorn: 0.28, win: 0.38, lose: 0.34,
};
const STREET = 0.07, FAR = { bark: 0.045, caw: 0.045, siren: 0.03, carhorn: 0.05 };

export { FAR };
export class ToySound {
  constructor(ctxFactory) {
    this.make = ctxFactory || (() => new (globalThis.AudioContext || globalThis.webkitAudioContext)({ latencyHint: 'interactive' }));
    this.ctx = null; this.ready = false; this.volume = 1; this.ambience = false;
    this.buffers = {}; this.last = {}; this.voices = { table: [], toy: [] };
  }

  async unlock() {
    if (!this.ctx) this.ctx = this.make();
    const ctx = this.ctx;
    // resume() has to be called right inside the gesture; it may never settle outside one, so do not wait long
    const resumed = ctx.state === 'running' || ctx.startRendering ? null : ctx.resume().catch(() => {});
    if (!this.ready) { this.build(); this.ready = true; this.setAmbience(this.ambience); }
    for (const name of TOY) if (!this.buffers[name]) { this.takes(name); await new Promise(done => setTimeout(done)); } // in slices, so the page never freezes
    if (resumed) await Promise.race([resumed, new Promise(done => setTimeout(done, 400))]);
  }

  build() {
    const ctx = this.ctx, sr = this.sr = Math.min(48000, ctx.sampleRate);
    const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
    const filter = (type, f, q, to) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };
    // everything -> limiter -> soft clip (never above 0.95) -> volume
    this.out = gain(this.volume, ctx.destination);
    const clip = ctx.createWaveShaper(), curve = new Float32Array(2049);
    for (let i = 0; i < 2049; i++) { const x = i / 1024 - 1, a = Math.abs(x); curve[i] = a < 0.8 ? x : Math.sign(x) * (0.8 + 0.18 * Math.tanh((a - 0.8) / 0.18)); }
    clip.curve = curve; clip.connect(this.out);
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -6; lim.knee.value = 6; lim.ratio.value = 12; lim.attack.value = 0.003; lim.release.value = 0.14;
    lim.connect(clip);
    this.bus = gain(0.8, lim);
    this.far = gain(0, filter('lowpass', 1500, 0.5, this.bus)); // the street, heard from a distance

    for (const name of TABLE) this.takes(name);
    this.loops = {};
    for (const name of LOOPS) {
      const street = name === 'street', src = ctx.createBufferSource();
      const pan = street ? this.far : this.panner(this.bus), amp = gain(street ? STREET : 0, pan), tone = filter('lowpass', 3000, 0.5, amp);
      src.buffer = this.buffer(renderLoop, name, street ? sr / 2 : sr); src.loop = true;
      src.connect(tone); src.start();
      this.loops[name] = { gain: amp.gain, rate: src.playbackRate, cut: tone.frequency, pan: pan.pan, on: false };
    }
  }

  buffer(render, name, rate, ...how) {
    const data = render(name, rate, ...how), b = this.ctx.createBuffer(1, data.length, rate);
    b.getChannelData(0).set(data);
    return b;
  }

  takes(name) { // buffers[strength][take]; the chip needs only half the sample rate, it has nothing above 4 kHz
    const toy = name in TOYS, layers = toy || FIXED.includes(name) ? 1 : LAYERS;
    return this.buffers[name] ||= Array.from({ length: layers }, (_, l) => Array.from({ length: variants(name) }, (_, k) =>
      (toy ? this.buffer(renderToy, name, this.sr / 2, k) : this.buffer(renderTable, name, this.sr, layers === 1 ? 1 : (l + 1) / LAYERS, k))));
  }

  panner(to) { const p = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : this.ctx.createGain(); p.connect(to); return p; }
  live() { return this.ready && (this.ctx.state === 'running' || !!this.ctx.startRendering); }

  setVolume(v) {
    if (Number.isNaN(+v)) return;
    this.volume = clamp(v, 0, 1);
    if (this.ready) this.out.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
  }

  setAmbience(on) {
    this.ambience = !!on;
    if (!this.ready) return;
    this.far.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.4);
    clearTimeout(this.timer);
    if (on) this.wait();
  }

  wait() { // every 6-18 s something happens down the street
    this.timer = setTimeout(() => {
      const names = Object.keys(FAR), name = names[Math.floor(Math.random() * names.length)];
      if (this.live()) this.fire(name, FAR[name] * (0.6 + 0.4 * Math.random()), 0, 1, this.far);
      this.wait();
    }, 6000 + 12000 * Math.random());
  }

  play(name, { v = 100, pan = 0 } = {}) {
    if (!this.live() || !(TABLE.includes(name) || TOY.includes(name))) return;
    const now = this.ctx.currentTime, last = this.last[name];
    const s = clamp(v, 0, V_MAX) / V_MAX, struck = this.takes(name).length > 1;
    if (last && now - last.t < REPEAT && !(struck && s > last.s * 1.5)) return; // chatter, unless this one is much harder
    this.last[name] = { t: now, s };
    this.fire(name, LEVEL[name] * (struck ? 0.1 + 0.9 * s ** 0.95 : 1), clamp(pan || 0, -1, 1), Math.sqrt(s), this.bus);
  }

  fire(name, level, pan, hard, to) {
    const ctx = this.ctx, now = ctx.currentTime, table = TABLE.includes(name), layers = this.takes(name);
    const takes = layers[clamp(Math.ceil(hard * layers.length) - 1, 0, layers.length - 1)];
    let k = Math.floor(Math.random() * takes.length);
    if (takes.length > 1 && k === this.last[name + '#']) k = (k + 1) % takes.length; // never the same take twice running
    this.last[name + '#'] = k;
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = takes[k];
    if (table) src.playbackRate.value = 0.96 + 0.08 * Math.random();
    g.gain.value = level;
    src.connect(g);
    let end = g;
    if (table && ctx.createStereoPanner) { end = ctx.createStereoPanner(); end.pan.value = pan; g.connect(end); }
    end.connect(to);
    const list = this.voices[table ? 'table' : 'toy'], voice = { src, g };
    if (list.length >= MAX_VOICES[table ? 'table' : 'toy']) { const old = list.shift(); old.g.gain.setTargetAtTime(0, now, 0.004); old.src.stop(now + 0.03); }
    list.push(voice);
    src.onended = () => { end.disconnect(); const i = list.indexOf(voice); if (i >= 0) list.splice(i, 1); };
    src.start();
  }

  // Steer one loop. If the game stops calling (hidden tab, crash) the sound fades out by itself.
  steer(name, level, rate, cut, pan) {
    const l = this.loops[name], now = this.ctx.currentTime;
    if (level < 0.0005) { if (l.on) { l.on = false; l.gain.cancelScheduledValues(now); l.gain.setTargetAtTime(0, now, 0.025); } return; }
    l.on = true;
    l.gain.cancelScheduledValues(now);
    l.gain.setTargetAtTime(level, now, 0.02); l.gain.setTargetAtTime(0, now + 0.3, 0.05);
    l.rate.setTargetAtTime(rate, now, 0.03); l.cut.setTargetAtTime(cut, now, 0.03);
    if (l.pan) l.pan.setTargetAtTime(pan, now, 0.03);
  }

  roll(speed, pan = 0, grate = false) {
    if (!this.live()) return;
    const s = clamp(speed, 0, V_MAX) / V_MAX, p = clamp(pan || 0, -1, 1), moving = s > 0.006;
    this.steer('roll', moving ? 0.23 * s ** 0.7 : 0, 0.65 + 0.85 * Math.sqrt(s), 500 + 4200 * s, p);
    this.steer('grate', moving && grate ? 0.08 + 0.3 * s ** 0.6 : 0, clamp(speed / 120, 0.3, 2), 5000, p);
  }

  rods(slide, spin) {
    if (!this.live()) return;
    const a = clamp(slide, 0, 235) / 235, b = clamp(spin, 0, 31) / 31;
    this.steer('rods', 0.07 * a ** 0.8 + 0.03 * b, 0.7 + 0.6 * a + 0.1 * b, 900 + 3600 * Math.max(a, 0.4 * b), 0);
  }

  silence() { if (this.ready) for (const name of ['roll', 'grate', 'rods']) this.steer(name, 0); }
}
