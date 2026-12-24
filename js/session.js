// Runs one match. Offline it just steps the simulation. Online it does rollback: your inputs apply
// at once, the opponent's are guessed (rods hold their last target) and, when the real ones arrive
// and differ, the match is rewound to that tick and replayed. Nobody waits for the network.
import { S, STATE_LEN, IN_LEN, TICK_RATE, POS_Q, ANG_Q, NR, step, neutralInput } from './sim.js';

const RING = 256;            // ticks of history kept
const MAX_AHEAD = 40;        // stop and wait if the opponent is this many ticks silent (0.67 s)
const DELAY = 1;             // ticks before your own input lands online
const HEAD = 6;              // packet header length, int32

// Heard and seen at once, even while still a guess. Everything else (goals, horns) waits for certainty.
const INSTANT = new Set(['stick', 'body', 'post', 'wall', 'net', 'clack', 'bang', 'chimney', 'ballout', 'timeout']);

const hash = st => { let h = 2166136261; for (const v of new Uint32Array(st.buffer)) h = Math.imul(h ^ v, 16777619); return h >>> 0; };

export class Session {
  // side: 0 Crows, 1 Yard Dogs. Online: send(ArrayBuffer). Offline: bot plays the other side.
  constructor({ side, state, send = null, bot = null, onEvent, epoch = 0 }) {
    Object.assign(this, { side, send, bot, onEvent });
    this.states = Array.from({ length: RING }, () => new Float64Array(STATE_LEN));
    this.inputs = [0, 1].map(() => Array.from({ length: RING }, neutralInput));
    this.used = Array.from({ length: RING }, neutralInput); // what we assumed the opponent did
    this.evs = Array.from({ length: RING }, () => []);
    this.offset = new Float64Array(STATE_LEN); // visual error left by a correction, fades out
    this.prev = new Float64Array(STATE_LEN); this.shown = new Float64Array(STATE_LEN); this.real = new Float64Array(STATE_LEN);
    this.epoch = epoch; // tells packets of this match from stragglers of the last one
    this.st = Float64Array.from(state, v => v + 0); // + 0 turns -0 into 0, as JSON does on the other side
    this.prev.set(this.st);
    this.base = this.tick = this.st[S.TICK]; // tick = number of steps done
    this.known = this.acked = this.tick - 1; // newest tick with the opponent's real input / that they have of ours
    this.told = this.tick;                   // events before this tick have been announced
    this.dirty = Infinity;                   // earliest tick that was played on a wrong guess
    this.played = []; this.replaying = false;
    for (const s of [0, 1]) { const a = this.holding(s); for (const i of this.inputs[s]) i.set(a); }
    this.acc = 0; this.adv = 0; this.peerAdv = 0; this.rtt = 0; this.stalled = 0; this.rolled = 0; this.lastSend = 0;
  }

  holding(s) { // an input that leaves the rods where they are
    const a = neutralInput();
    for (let i = 0; i < NR; i++) { const o = S.ROD + (s * NR + i) * 4; a[i * 2] = Math.round(this.st[o] * POS_Q); a[i * 2 + 1] = Math.round(this.st[o + 2] * ANG_Q); }
    return a;
  }

  // Call every frame. local = Int32Array(IN_LEN) of what the player wants right now.
  advance(dt, local) {
    // Whoever runs ahead slows down a touch, whoever is behind hurries, so both meet in the middle.
    const rate = this.send ? Math.max(0.8, Math.min(1.5, 1 - (this.adv - this.peerAdv) * 0.01)) : 1;
    this.acc = Math.min(this.acc + dt * TICK_RATE * rate, 15);
    if (this.dirty < this.tick) this.rewind();
    while (this.acc >= 1) {
      if (this.send && this.tick - this.known > MAX_AHEAD) { this.stalled += dt; this.acc = 1; break; }
      this.stalled = 0; this.acc -= 1;
      this.inputs[this.side][(this.tick + (this.send ? DELAY : 0)) % RING].set(local);
      if (this.bot) this.inputs[1 - this.side][this.tick % RING].set(this.bot.think(this.st));
      this.one();
    }
    const f = Math.exp(-dt * 16); for (let i = S.BX; i < STATE_LEN; i++) this.offset[i] *= f;
    if (this.send) this.flush();
    this.announce();
  }

  one() {
    const k = this.tick % RING, inp = this.inputs[1 - this.side];
    this.states[k].set(this.st);
    if (this.send && this.tick > this.known) inp[k].set(inp[(this.known + RING) % RING]); // guess: hold
    this.used[k].set(inp[k]);
    this.prev.set(this.st);
    const ev = this.evs[k]; ev.length = 0;
    step(this.st, [this.inputs[0][k], this.inputs[1][k]], ev);
    this.tick++;
    for (let i = 0; i < ev.length; i += 3) if (INSTANT.has(ev[i])) this.instant(ev[i], ev[i + 1], ev[i + 2]);
  }

  instant(type, a, b) { // once, even if a rewind replays the moment
    const t = this.tick;
    if (this.played.length > 40) this.played = this.played.filter(p => t - p.t < 60);
    if (this.replaying && (this.now - t > 14 || this.played.some(p => p.type === type && p.a === a && Math.abs(p.t - t) < 9))) return;
    this.played.push({ type, a, t }); this.onEvent(type, a, b);
  }

  rewind() {
    this.current(this.shown);
    const to = this.tick, from = Math.max(this.dirty, this.base);
    this.dirty = Infinity; this.rolled = to - from; this.now = to;
    this.st.set(this.states[from % RING]); this.tick = from;
    this.replaying = true; while (this.tick < to) this.one(); this.replaying = false;
    this.current(this.real, true);
    for (let i = S.BX; i < STATE_LEN; i++) { // glide to the corrected spot instead of jumping
      if (i > S.BZ && i < S.ROD) continue;
      const mine = i >= S.ROD && ((i - S.ROD) >> 4) === this.side, d = this.shown[i] - this.real[i];
      this.offset[i] = mine || Math.abs(d) > 14 ? 0 : d;
    }
  }

  // What to draw: between the last two ticks, plus any fading correction.
  current(out, raw = false) {
    const a = Math.min(1, this.acc), st = this.st, pr = this.prev;
    out.set(st);
    const jump = Math.abs(st[S.BZ] - pr[S.BZ]) > 12 || Math.abs(st[S.BX] - pr[S.BX]) > 12; // new ball, not a moving one
    for (let i = jump ? S.ROD : S.BX; i < STATE_LEN; i++) if (i <= S.BZ || i >= S.ROD) out[i] = pr[i] + (st[i] - pr[i]) * a + (raw ? 0 : this.offset[i]);
    return out;
  }

  flush() { // send every input the opponent has not confirmed yet; it is tiny
    const now = performance.now(); if (now - this.lastSend < 12) return; this.lastSend = now;
    const to = this.tick - 1 + DELAY, from = Math.max(this.acked + 1, this.base), n = Math.max(0, Math.min(120, to - from + 1));
    const p = new Int32Array(HEAD + n * IN_LEN);
    p[0] = this.epoch; p[1] = from; p[2] = n; p[3] = this.known; p[4] = Math.round(this.adv * 100); p[5] = this.tick;
    for (let i = 0; i < n; i++) p.set(this.inputs[this.side][(from + i) % RING], HEAD + i * IN_LEN);
    this.send(p.buffer);
  }

  receive(buf) {
    if (!(buf instanceof ArrayBuffer) || buf.byteLength % 4 || buf.byteLength < HEAD * 4) return;
    const p = new Int32Array(buf), [epoch, from, n, ack, adv, theirTick] = p;
    if (epoch !== this.epoch || n < 0 || n > 120 || p.length !== HEAD + n * IN_LEN || Math.abs(theirTick - this.tick) > 200) return; // another match, or damaged
    if (ack > this.acked && ack < this.tick + DELAY) this.acked = ack;
    this.peerAdv = adv / 100;
    this.adv += (this.tick - (theirTick + this.rtt * TICK_RATE / 2000) - this.adv) * 0.1;
    const inp = this.inputs[1 - this.side];
    for (let i = 0; i < n; i++) {
      const t = from + i; if (t <= this.known) continue; if (t > this.known + 1) break; // gaps fill themselves: senders repeat until acked
      const src = p.subarray(HEAD + i * IN_LEN, HEAD + (i + 1) * IN_LEN), k = t % RING;
      if (t < this.tick && t < this.dirty && src.some((v, j) => v !== this.used[k][j])) this.dirty = t;
      inp[k].set(src); this.known = t;
    }
  }

  get sure() { return this.send ? Math.min(this.known + 1, this.tick, this.dirty) : this.tick; } // every tick before this is final

  announce() {
    for (; this.told < this.sure; this.told++) {
      const ev = this.evs[this.told % RING];
      for (let i = 0; i < ev.length; i += 3) if (!INSTANT.has(ev[i])) this.onEvent(ev[i], ev[i + 1], ev[i + 2]);
    }
  }

  // Newest state both sides agree on, for an opponent who comes back.
  settled() { const t = this.sure; return t >= this.tick ? this.st : this.states[t % RING]; }
  // Fingerprint of a shared state, to catch any drift between the two computers.
  digest() { const t = Math.floor(Math.min(this.sure, this.tick - 1) / 60) * 60, h = this.hashAt(t); return h === null ? null : [t, h]; }
  hashAt(t) { return t < this.base || t > this.sure || t >= this.tick || t <= this.tick - RING + 2 ? null : hash(this.states[t % RING]); }
}
