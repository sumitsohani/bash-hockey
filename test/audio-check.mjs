// Numeric checks of js/audio.js, since a machine cannot listen.
//   node test/audio-check.mjs              all checks
//   node test/audio-check.mjs siren 1      also prints a coarse spectrogram of one sound (name, variant or take)
// In Node the ToySound class plays into FakeContext, a small imitation of the few WebAudio nodes it uses.
// test/audio.html runs the same runChecks() with the browser's own OfflineAudioContext.
import { ToySound, TABLE, TOY, LOOPS, FAR, variants, renderTable, renderToy, renderLoop } from '../js/audio.js';

// ---- analysis ---------------------------------------------------------------------------------

function power(x, at, n) { // Hann-windowed power spectrum of n (power of two) samples
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0, j = 0; i < n; i++) {
    re[j] = (x[at + i] || 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));
    let b = n >> 1; while (j & b) { j ^= b; b >>= 1; } j |= b;
  }
  for (let s = 2; s <= n; s *= 2) for (let k = 0; k < s / 2; k++) {
    const c = Math.cos(2 * Math.PI * k / s), d = -Math.sin(2 * Math.PI * k / s);
    for (let i = k; i < n; i += s) {
      const j = i + s / 2, a = re[j] * c - im[j] * d, b = re[j] * d + im[j] * c;
      re[j] = re[i] - a; im[j] = im[i] - b; re[i] += a; im[i] += b;
    }
  }
  const p = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) p[i] = (re[i] ** 2 + im[i] ** 2) / (n * n * 0.375 / 2);
  return p;
}
const dB = v => 10 * Math.log10(Math.max(v, 1e-14));
const aWeight = f => { const q = f * f; return (1.2589 * 148693636 * q * q / ((q + 424.36) * Math.sqrt((q + 11599.29) * (q + 544496.41)) * (q + 148693636))) ** 2; };

export function analyse(x, sr) {
  let peak = 0, sum = 0, sq = 0, bad = 0;
  for (const v of x) { if (!Number.isFinite(v)) bad++; peak = Math.max(peak, Math.abs(v)); sum += v; sq += v * v; }
  let end = x.length; while (end > 0 && Math.abs(x[end - 1]) < peak * 0.01) end--;
  const n = 2048, hop = 512, total = new Float64Array(n / 2);
  let loud = 0, frames = 0, mean = 0;
  for (let at = -n / 2; at < x.length - n / 2 || !frames; at += hop, frames++) {
    const p = power(x, at, n);
    let a = 0;
    for (let i = 1; i < n / 2; i++) { total[i] += p[i]; a += p[i] * aWeight(i * sr / n); }
    loud = Math.max(loud, a); mean += a;
  }
  let e = 0, m = 0, hi = 0, lo = 0;
  total.forEach((p, i) => { const f = i * sr / n; e += p; m += p * f; if (f > 4000) hi += p; if (f < 300) lo += p; });
  return { bad, peak, dc: sum / x.length, rms: Math.sqrt(sq / x.length), secs: end / sr, centroid: m / e, above4k: hi / e, below300: lo / e, loud: dB(loud), mean: dB(mean / frames), spectrum: total };
}

function pitch(x, sr, t, lo = 70, hi = 2200) { // autocorrelation; first lag that is nearly as good as the best
  const at = Math.round(t * sr), n = Math.round(0.035 * sr), c = [];
  let best = 0;
  for (let lag = Math.floor(sr / hi); lag <= sr / lo; lag++) {
    let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i < n; i++) { const a = x[at + i] || 0, b = x[at + i + lag] || 0; ab += a * b; aa += a * a; bb += b * b; }
    c[lag] = ab / Math.sqrt(aa * bb + 1e-12); best = Math.max(best, c[lag]);
  }
  for (let lag = Math.floor(sr / hi) + 1; lag < c.length - 1; lag++) if (c[lag] > 0.9 * best && c[lag] >= c[lag - 1] && c[lag] >= c[lag + 1]) return sr / lag;
  return 0;
}

export function spectrogram(x, sr, rows = 30) {
  const edges = [0, 150, 300, 450, 600, 800, 1000, 1300, 1700, 2200, 2800, 3400, 4000, 5500, 8000, 16000], n = 1024;
  const out = ['   ms ' + edges.slice(1).map(f => String(f).padStart(6)).join('')];
  for (let k = 0, hop = Math.max(256, Math.ceil(x.length / rows)); k * hop < x.length; k++) {
    const p = power(x, k * hop - n / 2, n), b = edges.slice(1).map(() => 0);
    p.forEach((v, i) => { const j = edges.findIndex(f => f > i * sr / n); if (j > 0) b[j - 1] += v; });
    out.push(String(Math.round(k * hop / sr * 1000)).padStart(5) + ' ' + b.map(v => (dB(v) < -75 ? '.' : dB(v).toFixed(0)).padStart(6)).join(''));
  }
  return out.join('\n');
}

// ---- stand-in WebAudio (Node only) --------------------------------------------------------------

const BLOCK = 128;
class Param {
  constructor(v) { this.v = v; this.ev = []; this.act = null; this.t = 0; }
  get value() { return this.v; }
  set value(v) { this.check(v); this.v = v; this.act = null; }
  check(...a) { if (!a.every(Number.isFinite)) throw new TypeError('non-finite AudioParam value'); }
  setTargetAtTime(v, t, tc) { this.check(v, t, tc); this.ev.push({ v, t, tc }); this.ev.sort((a, b) => a.t - b.t); }
  cancelScheduledValues(t) { this.check(t); this.ev = this.ev.filter(e => e.t < t); if (this.act && this.act.t >= t) this.act = null; }
  at(t) { // called once per block, in order
    if (this.act) this.v = this.act.v + (this.v - this.act.v) * Math.exp(-(t - this.t) / this.act.tc);
    this.t = t;
    while (this.ev.length && this.ev[0].t <= t + 1e-9) this.act = this.ev.shift();
    return this.v;
  }
}
class Node_ {
  constructor(ctx, run) { this.ctx = ctx; this.run = run; this.inputs = []; this.block = -1; this.out = [new Float32Array(BLOCK), new Float32Array(BLOCK)]; }
  connect(to) { to.inputs.push(this); return to; }
  disconnect() { for (const n of this.ctx.nodes) n.inputs = n.inputs.filter(i => i !== this); }
  pull(b) {
    if (this.block === b) return this.out;
    this.block = b;
    const x = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    for (const n of this.inputs) { const y = n.pull(b); for (let c = 0; c < 2; c++) for (let i = 0; i < BLOCK; i++) x[c][i] += y[c][i]; }
    this.run(x, this.out, b * BLOCK / this.ctx.sampleRate);
    return this.out;
  }
}
export class FakeContext {
  constructor(channels, length, sampleRate) {
    Object.assign(this, { length, sampleRate, currentTime: 0, state: 'suspended', nodes: [], stops: [], started: 0 });
    this.destination = this.node((x, o) => { o[0].set(x[0]); o[1].set(x[1]); });
  }
  node(run) { const n = new Node_(this, run); this.nodes.push(n); return n; }
  createBuffer(ch, length, rate) { const d = new Float32Array(length); return { length, sampleRate: rate, getChannelData: () => d }; }
  createGain() { const n = this.node((x, o, t) => { const a = n.last ?? n.gain.v, b = n.gain.at(t); n.last = b; for (let c = 0; c < 2; c++) for (let i = 0; i < BLOCK; i++) o[c][i] = x[c][i] * (a + (b - a) * i / BLOCK); }); n.gain = new Param(1); return n; }
  createStereoPanner() { const n = this.node((x, o, t) => { const p = (n.pan.at(t) + 1) * Math.PI / 4, l = Math.cos(p), r = Math.sin(p); for (let i = 0; i < BLOCK; i++) { o[0][i] = x[0][i] * l; o[1][i] = x[0][i] * r; } }); n.pan = new Param(0); return n; } // mono input
  createBiquadFilter() { // lowpass; Q is in dB as in the spec
    const s = [[0, 0, 0, 0], [0, 0, 0, 0]];
    const n = this.node((x, o, t) => {
      const w = 2 * Math.PI * Math.min(0.499, n.frequency.at(t) / this.sampleRate), c = Math.cos(w), al = Math.sin(w) / (2 * 10 ** (n.Q.v / 20)), a0 = 1 + al;
      for (let ch = 0; ch < 2; ch++) { let [x1, x2, y1, y2] = s[ch]; for (let i = 0; i < BLOCK; i++) { const v = x[ch][i], y = ((1 - c) * (v / 2 + x1 + x2 / 2) + 2 * c * y1 - (1 - al) * y2) / a0; x2 = x1; x1 = v; y2 = y1; y1 = y; o[ch][i] = y; } s[ch] = [x1, x2, y1, y2]; }
    });
    n.frequency = new Param(350); n.Q = new Param(1); return n;
  }
  createWaveShaper() { const n = this.node((x, o) => { const k = n.curve, m = k.length - 1; for (let c = 0; c < 2; c++) for (let i = 0; i < BLOCK; i++) { const p = Math.max(0, Math.min(m, (x[c][i] + 1) / 2 * m)), j = Math.min(m - 1, Math.floor(p)); o[c][i] = k[j] + (k[j + 1] - k[j]) * (p - j); if (Math.abs(x[c][i]) > 0.8) this.bent = (this.bent || 0) + 1; } }); return n; }
  createDynamicsCompressor() { // static curve and make-up gain as browsers do it; attack and release simplified; no 6 ms look-ahead
    let env = 1;
    const n = this.node((x, o) => {
      const T = n.threshold.v, W = n.knee.v, R = n.ratio.v;
      const gainFor = l => { const over = l - T; return over <= 0 ? 0 : over < W ? -(1 - 1 / R) * over * over / (2 * W) : -(1 - 1 / R) * (over - W / 2); };
      const makeup = 10 ** (-gainFor(0) * 0.6 / 20), at = Math.exp(-1 / (n.attack.v * this.sampleRate)), re = Math.exp(-1 / (n.release.v * this.sampleRate));
      for (let i = 0; i < BLOCK; i++) {
        const g = 10 ** (gainFor(20 * Math.log10(Math.max(Math.abs(x[0][i]), Math.abs(x[1][i]), 1e-6))) / 20);
        env = g < env ? g + (env - g) * at : g + (env - g) * re;
        o[0][i] = x[0][i] * env * makeup; o[1][i] = x[1][i] * env * makeup;
      }
    });
    for (const [k, v] of Object.entries({ threshold: -24, knee: 30, ratio: 12, attack: 0.003, release: 0.25 })) n[k] = new Param(v);
    return n;
  }
  createBufferSource() {
    let pos = 0, on = false, stop = Infinity, done = false;
    const n = this.node((x, o, t) => {
      o[0].fill(0); o[1].fill(0);
      if (!on || done) return;
      const d = n.buffer.getChannelData(0), rate = n.playbackRate.at(t) * n.buffer.sampleRate / this.sampleRate;
      for (let i = 0; i < BLOCK; i++) {
        if ((!n.loop && pos >= d.length) || t + i / this.sampleRate >= stop) { done = true; n.onended?.(); this.nodes.splice(this.nodes.indexOf(n), 1); return; }
        const j = Math.floor(pos), a = d[j], b = j + 1 < d.length ? d[j + 1] : n.loop ? d[0] : 0;
        o[0][i] = o[1][i] = a + (b - a) * (pos - j);
        pos += rate; if (n.loop && pos >= d.length) pos -= d.length;
      }
    });
    n.playbackRate = new Param(1); n.loop = false;
    n.start = () => { on = true; this.started++; }; n.stop = t => { stop = t; };
    return n;
  }
  resume() { if (!this.go) return Promise.reject(new Error('not rendering')); this.go(); return Promise.resolve(); }
  suspend(t) { return new Promise(hit => this.stops.push({ b: Math.floor(t * this.sampleRate / BLOCK), hit })); }
  async startRendering() {
    const out = [new Float32Array(this.length), new Float32Array(this.length)];
    this.state = 'running';
    for (let b = 0; b * BLOCK < this.length; b++) {
      this.currentTime = b * BLOCK / this.sampleRate;
      for (const s of this.stops.filter(q => q.b === b)) { const wait = new Promise(go => { this.go = go; }); s.hit(); await wait; }
      const y = this.destination.pull(b);
      for (let c = 0; c < 2; c++) out[c].set(y[c].subarray(0, Math.min(BLOCK, this.length - b * BLOCK)), b * BLOCK);
    }
    return { getChannelData: c => out[c] };
  }
}

// Render ToySound with script = [[time, sound => ...], ...]
async function perform(Ctx, secs, script, before) {
  const sr = 48000, ctx = new Ctx(2, Math.round(secs * sr), sr), sound = new ToySound(() => ctx);
  before?.(sound);
  await sound.unlock();
  for (const [t, fn] of script) ctx.suspend(t).then(() => { fn(sound); ctx.resume(); });
  const buf = await ctx.startRendering();
  sound.setAmbience(false);
  return { L: buf.getChannelData(0), R: buf.getChannelData(1), sr, ctx, sound };
}

// ---- the checks ---------------------------------------------------------------------------------

const SECS = { // sensible audible length, from-to
  stick: [0.02, 0.13], body: [0.05, 0.2], wall: [0.08, 0.32], post: [0.12, 0.42], net: [0.3, 0.6], clack: [0.04, 0.2], bang: [0.3, 0.95], chimney: [1.2, 1.5], ballout: [0.2, 0.5],
  goal: [2.3, 2.7], horn: [1.7, 1.9], start: [0.8, 1], timeout: [0.35, 0.5], beep: [0.05, 0.12], tick: [0.04, 0.1], grunt: [0.13, 0.5], bark: [0.12, 0.75], caw: [0.7, 1.4], siren: [2.2, 2.6], carhorn: [0.5, 0.7], win: [1.7, 2.1], lose: [1.1, 1.3],
};

export async function runChecks(Ctx, log) {
  let failed = 0;
  const ok = (cond, text) => { if (!cond) failed++; log((cond ? 'ok    ' : 'FAIL  ') + text); };
  const f = (v, n = 0, w = 7) => v.toFixed(n).padStart(w);
  const cut = (x, sr, a, b) => x.subarray(Math.round(a * sr), Math.round(b * sr));

  log('--- raw renders, table at 48 kHz, toy speaker at 24 kHz\nsound         secs   peak  dc x1000  centroid  >4k %  <300 %');
  const A = {}; let bad = [];
  for (const sr of [44100, 48000]) for (const name of [...TABLE, ...TOY]) {
    const toy = TOY.includes(name), rate = toy ? sr / 2 : sr, hards = toy || ['bang', 'chimney', 'ballout'].includes(name) ? [1] : [0.25, 0.5, 0.75, 1];
    for (const hard of hards) for (let k = 0; k < variants(name); k++) {
      const x = toy ? renderToy(name, rate, k) : renderTable(name, sr, hard, k), a = analyse(x, rate), id = name + (hards.length > 1 ? '@' + hard : '') + '#' + k;
      if (a.bad) bad.push(id + ' NaN');
      if (a.peak < 0.1 || a.peak > 0.95) bad.push(id + ' peak ' + a.peak);
      if (Math.abs(a.dc) > 0.003) bad.push(id + ' dc ' + a.dc);
      if (a.secs < SECS[name][0] || a.secs > SECS[name][1]) bad.push(id + ' secs ' + a.secs.toFixed(3));
      if (Math.abs(x[x.length - 1]) > 0.01) bad.push(id + ' ends abruptly');
      if (sr === 48000) { A[id] = a; if (toy || k === 0) log(id.padEnd(12) + f(a.secs, 2, 6) + f(a.peak, 2) + f(a.dc * 1000, 2, 10) + f(a.centroid, 0, 10) + f(a.above4k * 100, 2) + f(a.below300 * 100, 1, 8)); }
    }
  }
  ok(!bad.length, 'finite, peak 0.1-0.95, no DC, sensible length, clean ending (44.1 and 48 kHz) ' + bad.join('; '));

  const all = p => Object.entries(A).filter(([k]) => k.startsWith(p)).map(([, a]) => a), cents = p => all(p).map(a => a.centroid);
  ok([0.25, 0.5, 0.75, 1].every(h => Math.min(...cents('stick@' + h)) > 1.8 * Math.max(...cents('body@' + h))), 'stick much brighter than body at every strength');
  ok(['stick', 'body', 'wall', 'post', 'clack'].every(n => A[n + '@1#0'].centroid > 1.1 * A[n + '@0.25#0'].centroid), 'harder hits are brighter');
  ok(Math.max(...cents('bang')) < Math.min(...Object.entries(A).filter(([k]) => !k.startsWith('bang')).map(([, a]) => a.centroid)), 'bang has the lowest centroid of all');
  const toys = TOY.flatMap(n => all(n + '#'));
  ok(toys.every(a => a.above4k < 0.01 && a.below300 < 0.1), `toy speaker: at most ${(100 * Math.max(...toys.map(a => a.above4k))).toFixed(2)} % of energy above 4 kHz, ${(100 * Math.max(...toys.map(a => a.below300))).toFixed(1)} % below 300 Hz`);

  // five different grunts: compare third-octave-ish spectra, length and pitch
  const bands = a => Array.from({ length: 20 }, (_, k) => { let e = 0; for (let i = Math.round(12 * 2 ** (k / 6)); i < 12 * 2 ** ((k + 1) / 6); i++) e += a.spectrum[i]; return dB(e / a.spectrum.reduce((p, q) => p + q)); });
  const G = Array.from({ length: variants('grunt') }, (_, k) => ({ b: bands(A['grunt#' + k]), secs: A['grunt#' + k].secs, hz: pitch(renderToy('grunt', 48000, k), 48000, 0.1, 70, 400) }));
  let least = 1e9;
  G.forEach((a, i) => G.slice(i + 1).forEach(b => { least = Math.min(least, Math.sqrt(a.b.reduce((s, v, k) => s + (v - b.b[k]) ** 2, 0) / 20)); }));
  ok(G.length >= 5 && least > 3, `${G.length} grunts, closest pair differs by ${least.toFixed(1)} dB rms; pitch ${G.map(g => g.hz.toFixed(0))} Hz; length ${G.map(g => g.secs.toFixed(2))} s`);

  const at = (name, times, lo) => { const x = renderToy(name, 48000, 0); return times.map(t => pitch(x, 48000, t, lo)); };
  const near = (got, want) => got.every((v, i) => Math.abs(v / want[i] - 1) < 0.04), show = v => v.map(q => q.toFixed(0)).join(' ');
  let p = at('start', [0.03, 0.22, 0.41], 400); ok(near(p, [660, 880, 1175]), 'start beeps rise: ' + show(p));
  p = at('timeout', [0.05, 0.28], 400); ok(near(p, [988, 740]), 'timeout two tones: ' + show(p));
  p = at('lose', [0.04, 0.21, 0.38, 0.55, 0.75, 1.1], 180); ok(p.every((v, i) => !i || v < p[i - 1]), 'lose falls: ' + show(p));
  p = at('siren', [0.3, 0.6, 1.25, 1.85, 2.2], 500); ok(p[1] > 1.5 * p[2] && p[3] > 1.4 * p[2], 'siren wails up and down: ' + show(p));

  for (const name of LOOPS) {
    const x = renderLoop(name, 48000), a = analyse(x, 48000);
    let step = 0; for (let i = 1; i < x.length; i++) step = Math.max(step, Math.abs(x[i] - x[i - 1]));
    ok(!a.bad && a.peak < 0.95 && Math.abs(a.dc) < 0.003 && Math.abs(x[0] - x[x.length - 1]) <= step, `loop ${name}: ${(x.length / 48000).toFixed(1)} s, centroid ${a.centroid.toFixed(0)} Hz, crest ${(20 * Math.log10(a.peak / a.rms)).toFixed(0)} dB, seam step ${Math.abs(x[0] - x[x.length - 1]).toFixed(3)} (largest inside ${step.toFixed(3)})`);
  }

  log('--- through ToySound, master bus included (loudness = A-weighted, loudest 43 ms)');
  const idle = new ToySound(() => new Ctx(2, 128, 48000));
  idle.play('goal'); idle.roll(100, 0, true); idle.rods(100, 10); idle.silence(); idle.setVolume(0.4); idle.setAmbience(false);
  ok(!idle.ctx, 'every call before unlock is a harmless no-op');

  const reel = [], where = {};
  const add = (id, len, fn) => { const t = reel.length ? where.end : 0.1; reel.push([t, fn]); where[id] = [t, t + len]; where.end = t + len + 0.4; };
  for (const name of [...TABLE, ...TOY]) {
    const len = SECS[name][1];
    if (['stick', 'body', 'wall', 'post', 'net', 'clack'].includes(name)) for (const v of [20, 100, 340]) add(name + ' ' + v, len, s => s.play(name, { v }));
    else add(name, len, s => s.play(name));
  }
  const every = (id, len, fn) => { const t = where.end; for (let k = 0; k * 0.05 < len; k++) reel.push([t + k * 0.05, fn]); where[id] = [t + 0.15, t + len]; where.end = t + len + 0.6; };
  for (const v of [30, 100, 340]) every('roll ' + v, 1, s => s.roll(v, 0, false));
  every('grate 100', 1, s => s.roll(100, 0, true));
  every('rods 100/10', 1, s => s.rods(100, 10));
  every('rods 235/31', 1, s => s.rods(235, 31));
  add('street', 4, s => s.setAmbience(true));
  for (const n of ['bark', 'caw', 'siren', 'carhorn']) add('far ' + n, 2.5, s => { s.far.gain.value = 1; s.loops.street.gain.value = 0; s.fire(n, FAR[n], 0, 1, s.far); });
  const R = await perform(Ctx, where.end, reel), M = {};
  for (const id of Object.keys(where)) if (id !== 'end') M[id] = analyse(cut(R.L, R.sr, ...where[id]), R.sr);
  log(Object.entries(M).map(([k, a]) => k.padEnd(14) + 'peak' + f(a.peak, 3) + '  loudness' + f(a.loud, 1) + '  mean' + f(a.mean, 1) + '  centroid' + f(a.centroid)).join('\n'));
  const shots = Object.entries(M).filter(([k]) => !/roll|grate|rods|street|far/.test(k));
  ok(shots.every(([, a]) => a.peak > 0.02 && a.peak < 0.96), 'every one-shot audible and unclipped on the master');
  for (const n of ['stick', 'body', 'wall', 'post', 'net', 'clack']) ok(M[n + ' 20'].loud + 4 < M[n + ' 100'].loud && M[n + ' 100'].loud + 3 < M[n + ' 340'].loud, `${n} gets louder with v: ${[20, 100, 340].map(v => M[n + ' ' + v].loud.toFixed(1)).join(' ')}`);
  for (const n of ['stick', 'wall']) ok(M[n + ' 100'].loud - M['roll 100'].loud > 8, `${n} at 100 is ${(M[n + ' 100'].loud - M['roll 100'].loud).toFixed(1)} dB over rolling at 100`);
  const street = M.goal.loud - M.street.mean;
  ok(street > 18 && street < 26, `street hum ${street.toFixed(1)} dB under the goal buzzer`);
  for (const n of ['bark', 'caw', 'siren', 'carhorn']) { const d = M.goal.loud - M['far ' + n].loud; ok(d > 16 && d < 26, `distant ${n} ${d.toFixed(1)} dB under the goal buzzer`); }

  const pile = await perform(Ctx, 3, [[0.1, s => { for (const n of ['goal', 'horn', 'bang', 'win']) s.play(n); for (const n of ['stick', 'wall', 'post', 'net', 'clack', 'body']) s.play(n, { v: 340 }); s.roll(340, 0, true); s.rods(235, 31); }]]);
  ok(analyse(pile.L, 48000).peak < 0.96, 'ten loudest sounds at once peak at ' + analyse(pile.L, 48000).peak.toFixed(3));
  let count = 0;
  await perform(Ctx, 1, [[0.1, s => { const fire = s.fire; s.fire = (...a) => { count++; fire.apply(s, a); }; }], ...Array.from({ length: 50 }, (_, i) => [0.1 + (i + 1) * 0.004, s => s.play('stick', { v: 100 })])]);
  ok(count >= 6 && count <= 9, `50 identical hits in 0.2 s became ${count}`);
  let most = 0;
  const fast = await perform(Ctx, 1.8, Array.from({ length: 60 }, (_, i) => [0.1 + i * 0.012, s => { s.play(['wall', 'post', 'net', 'clack'][i % 4], { v: 200 }); most = Math.max(most, s.voices.table.length); }]));
  ok(most === 14 && fast.sound.voices.table.length === 0 && analyse(fast.L, 48000).peak < 0.96, `60 hits in 0.7 s: at most ${most} voices, all released afterwards, peak ${analyse(fast.L, 48000).peak.toFixed(2)}`);
  const rms = (q, a, b) => analyse(cut(q.L, q.sr, a, b), q.sr).rms;
  const wd = await perform(Ctx, 2, [[0.1, s => s.roll(150, 0)], [1.2, s => s.roll(150, 0)], [1.3, s => s.silence()]]);
  const wr = [[0.2, 0.35], [0.9, 1.1], [1.22, 1.3], [1.6, 1.9]].map(q => rms(wd, ...q));
  ok(wr[1] < wr[0] / 100 && wr[2] > wr[0] / 3 && wr[3] < wr[0] / 100, 'rolling fades when no longer called, and on silence(): rms ' + wr.map(v => v.toFixed(5)).join(' '));
  const pan = await perform(Ctx, 1.4, [[0.1, s => s.play('wall', { v: 200, pan: -0.8 })], [0.7, s => s.play('beep', { pan: -0.8 })]]);
  const lr = (a, b) => 20 * Math.log10(analyse(cut(pan.L, 48000, a, b), 48000).rms / analyse(cut(pan.R, 48000, a, b), 48000).rms);
  ok(lr(0.1, 0.4) > 8 && Math.abs(lr(0.7, 0.8)) < 0.1, `wall panned left by ${lr(0.1, 0.4).toFixed(1)} dB; toy speaker stays mono`);
  const quiet = await perform(Ctx, 0.6, [[0.1, s => s.play('horn')]], s => s.setVolume(0));
  ok(analyse(quiet.L, 48000).peak < 1e-4, 'volume set before unlock is remembered');
  const odd = await perform(Ctx, 0.5, [[0.1, s => { s.play('nope'); s.play('toString'); s.play('stick', { v: NaN, pan: NaN }); s.play('post'); s.roll(NaN, NaN); s.rods(NaN, NaN); s.setVolume(NaN); s.unlock(); s.unlock(); }]]);
  ok(!analyse(odd.L, 48000).bad && odd.sound.volume === 1 && Math.abs(analyse(odd.L, 48000).rms / analyse(odd.R, 48000).rms - 1) < 0.01, 'unknown names, NaN arguments and repeated unlock() do no harm');
  log(failed ? `\n${failed} CHECKS FAILED` : '\nall checks passed');
  return failed;
}

if (typeof process !== 'undefined' && process.argv[1]?.endsWith('audio-check.mjs')) {
  const [, , name, k = 0] = process.argv, sr = 48000;
  if (name) console.log(spectrogram(LOOPS.includes(name) ? renderLoop(name, sr) : TOY.includes(name) ? renderToy(name, sr, +k) : renderTable(name, sr, 0.75, +k), sr) + '\n');
  for (let i = 0; i < 3; i++) { const t = performance.now(), done = new ToySound(() => new FakeContext(2, 128, sr)).unlock(), first = performance.now() - t; await done; console.log(`unlock #${i + 1}: longest block ${first.toFixed(0)} ms, complete after ${(performance.now() - t).toFixed(0)} ms`); }
  // ambience events: run the timers by hand
  const real = globalThis.setTimeout, waits = []; let next;
  const s = new ToySound(() => new FakeContext(2, 128, sr)); await s.unlock();
  globalThis.setTimeout = (fn, ms) => { waits.push(ms); next = fn; return 0; };
  s.setAmbience(true);
  const heard = new Set(), fire = s.fire; s.fire = (n, ...a) => { heard.add(n); fire.call(s, n, ...a); };
  for (let i = 0; i < 200; i++) next();
  globalThis.setTimeout = real;
  console.log(`ambience waits ${(Math.min(...waits) / 1000).toFixed(1)}-${(Math.max(...waits) / 1000).toFixed(1)} s, heard ${[...heard].join(', ')}`);
  process.exitCode = await runChecks(FakeContext, m => console.log(m)) ? 1 : 0;
}
