// Turns mouse, keys and touch into what your two hands do on the real thing: one hand on a skater's
// rod (push, pull, twist), the other on the goalie's.
import { S, NR, RODS, BTN, POS_Q, ANG_Q, IN_LEN, PHASE, neutralInput } from './sim.js';

const SLIDE = 0.05, TWIST = 0.0105; // cm and radians per pixel of mouse travel
export const HANDLES = [1, 2, 0]; // your rods in the order their handles sit, left to right: keys 1 2 3, and the buttons
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const isTouch = matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;

export class Input {
  constructor(canvas, hooks) {
    Object.assign(this, { canvas, hooks });
    this.opt = { sens: 1, auto: true, autog: isTouch };
    this.keys = new Set(); this.out = neutralInput(); this.on = false; this.reset();
    const c = canvas;
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('pointerdown', e => {
      if (!this.on) return;
      this.ready();
      if (e.pointerType === 'touch') { this.touchStart(e); return; }
      if (document.pointerLockElement !== c) { this.lock(); if (!this.grabbed) { this.grabbed = true; hooks.grabbed?.(); return; } } // first click only grabs
      if (e.button === 0) this.snap(1); else if (e.button === 2) this.snap(-1); else if (e.button === 1) { e.preventDefault(); this.reach(1, true); }
    });
    addEventListener('mousemove', e => { if (this.on && !this.fingers.size && (document.pointerLockElement === c || e.target === c)) this.move(e.movementX, e.movementY); });
    c.addEventListener('pointermove', e => { if (e.pointerType === 'touch') this.touchMove(e); });
    for (const t of ['pointerup', 'pointercancel']) c.addEventListener(t, e => this.touchEnd(e));
    c.addEventListener('wheel', e => {
      if (!this.on) return; e.preventDefault(); this.swipe(e);
    }, { passive: false });
    addEventListener('keydown', e => {
      if (!this.on || e.metaKey || e.ctrlKey || e.altKey || e.target.tagName === 'INPUT') return;
      const k = e.code;
      if (/^(Arrow|Space|Tab|Slash|Enter)/.test(k)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(k);
      if (/^Digit[123]$/.test(k)) this.pick(HANDLES[k[5] - 1]);
      else if (k === 'KeyQ') this.reach(-1); else if (k === 'KeyE') this.reach(1); else if (k === 'Tab') this.reach(1, true);
      else if (k === 'Space') { this.ready(); this.snap(1); }
      else if (k === 'ShiftRight' || k === 'Slash') this.snap(-1);
      else if (k === 'KeyB') this.press(BTN.BANG);
      else if (k === 'KeyT') this.press(BTN.TIMEOUT);
      else if (k === 'Enter') this.ready();
      else hooks.key?.(k);
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }

  lock() { // raw mouse motion if the browser offers it, plain pointer lock if not, neither is fine too
    const ask = o => { try { const p = this.canvas.requestPointerLock?.(o); return p?.catch ? p : Promise.resolve(); } catch (e) { return Promise.reject(e); } };
    ask({ unadjustedMovement: true }).catch(() => ask().catch(() => {}));
  }

  reset() {
    this.pos = RODS.map(r => r.home); this.ang = [0, 0, 0, 0]; this.active = 1; this.manual = 0; this.autoAt = -1e9; this.wheel = { t: -1e9, stepT: -1e9, dir: 0, sum: 0, low: 0, done: false }; this.pulse = {};
    this.lastSnap = 0; this.kickT = 0; this.kickD = 1; this.goalieHome = 0; this.gTouch = 0; this.grabbed = false; this.fingers = new Map();
  }
  // Take hold of the rods where they are, e.g. after coming back to a game in progress.
  adopt(st, side) {
    for (let i = 0; i < NR; i++) { const o = S.ROD + (side * NR + i) * 4; this.pos[i] = st[o]; this.ang[i] = st[o + 2]; }
    this.goalieHome = Math.round(this.ang[3] / (2 * Math.PI)) * 2 * Math.PI;
  }

  press(bit) { this.pulse[bit] = 5; } // held for 5 ticks so it cannot be missed
  ready() { if (this.phase === PHASE.PRE) this.press(BTN.READY); }
  pick(i) { this.active = i; this.manual = performance.now(); this.hooks.picked?.(i); }

  // Reach for the next handle to the left (-1) or right (1).
  reach(d, wrap) {
    // If the rods just switched by themselves, you were still reaching from the old one: don't go one too far.
    const at = HANDLES.indexOf(performance.now() - this.autoAt < 300 ? this.autoFrom : this.active) + d;
    this.autoAt = -1e9; this.pick(HANDLES[wrap ? (at + 3) % 3 : clamp(at, 0, 2)]);
  }

  // Two fingers sideways on a trackpad, or a notch of the wheel. A swipe coasts on for up to a second
  // after the fingers lift, so it counts once, until it stops, turns round, or is pushed again.
  swipe(e) {
    const flat = Math.abs(e.deltaX) > Math.abs(e.deltaY), v = flat ? -e.deltaX : e.deltaY, m = Math.abs(v), dir = Math.sign(v); if (!m) return;
    const raw = flat ? e.wheelDeltaX : e.wheelDeltaY, pad = e.deltaMode === 0 && (raw === undefined ? m < 40 : Math.abs(Math.abs(raw) - 3 * m) < 1);
    const w = this.wheel, now = performance.now(), since = now - w.stepT;
    if (now - w.t > 140 || dir !== w.dir || (w.done && since > 180 && m > w.low * 2 + 8) || (!pad && since > 90)) { w.done = false; w.sum = 0; }
    w.t = now; w.dir = dir; w.sum += m;
    if (!w.done && (!pad || w.sum > 24)) { w.done = true; w.stepT = now; w.low = m; this.reach(dir); }
    else if (w.done) w.low = since < 180 ? m : Math.min(w.low, m);
  }

  move(mx, my) { // a mouse or finger moved by this many pixels
    const s = this.opt.sens, i = this.active, d = this.side ? -1 : 1, across = this.mode === 'side';
    let slide = across ? mx * d : -my, twist = across ? my * d : mx; // push away from you = forward
    // A real wrist mostly does one thing at a time: play down the few stray pixels of the other axis.
    if (Math.abs(slide) > 3 * Math.abs(twist)) twist *= 0.35; else if (Math.abs(twist) > 3 * Math.abs(slide)) slide *= 0.35;
    this.pos[i] = clamp(this.pos[i] + slide * SLIDE * s, RODS[i].min, RODS[i].max);
    this.ang[i] += twist * TWIST * s;
  }

  // Wrist snap: whip the rod once around, in the direction that sends the ball toward their goal.
  snap(dir) {
    const now = performance.now(); if (now - this.lastSnap < 170) return; this.lastSnap = now;
    const right = this.ball && this.ball.z > RODS[this.active].lane;
    this.ang[this.active] += (right ? -1 : 1) * dir * 2 * Math.PI;
  }
  kick() { if (this.kickT <= 0) { this.kickT = 0.26; this.kickD = this.ball && this.ball.z < this.pos[3] ? 1 : -1; } }

  touchStart(e) {
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* synthetic event */ }
    this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now(), d: 0, goalie: e.clientX < innerWidth * 0.36 });
  }
  touchMove(e) {
    const f = this.fingers.get(e.pointerId); if (!f) return;
    const dx = e.clientX - f.x, dy = e.clientY - f.y; f.x = e.clientX; f.y = e.clientY; f.d += Math.hypot(dx, dy);
    if (!f.goalie) { this.move(dx * 1.9, dy * 1.9); return; }
    const w = this.mode === 'side' ? dy * (this.side ? -1 : 1) : dx;
    this.pos[3] = clamp(this.pos[3] + w * 0.09 * this.opt.sens, RODS[3].min, RODS[3].max); this.gTouch = performance.now();
  }
  touchEnd(e) {
    const f = this.fingers.get(e.pointerId); if (!f) return; this.fingers.delete(e.pointerId);
    if (f.d < 12 && performance.now() - f.t < 260) { if (f.goalie) this.kick(); else this.snap(1); }
  }

  // Once per frame: read held keys, look after rod switching, return the input for the simulation.
  sample(dt, st, side, mode) {
    this.side = side; this.mode = mode; this.phase = st[S.PHASE];
    const now = performance.now(), g = side ? -1 : 1, across = mode === 'side', has = k => (this.keys.has(k) ? 1 : 0);
    const b = this.ball = { x: st[S.BX] * g, z: st[S.BZ] * g, vx: st[S.BVX] * g, vz: st[S.BVZ] * g };
    const kx = has('ArrowRight') - has('ArrowLeft'), ky = has('ArrowDown') - has('ArrowUp');
    const vs = 85 * dt / SLIDE / this.opt.sens, vt = 11 * dt / TWIST / this.opt.sens; // arrows act like a steady hand
    if (kx) this.move(kx * (across ? vs : vt), 0);
    if (ky) this.move(0, ky * (across ? vt : vs));

    const live = this.phase === PHASE.PLAY;
    if (this.opt.auto && live && now - this.manual > 1600 && now - this.lastSnap > 120) {
      const px = b.x + b.vx * 0.03, pz = b.z + b.vz * 0.03; // looking further ahead only made it switch back and forth
      const far = i => Math.hypot(px - clamp(px, RODS[i].min, RODS[i].max), pz - RODS[i].lane);
      let best = this.active; for (let i = 0; i < 3; i++) if (far(i) < far(best) - (best === this.active ? 2.2 : 0)) best = i;
      if (best !== this.active) { this.autoFrom = this.active; this.autoAt = now; this.active = best; this.hooks.picked?.(best); }
    }
    // Goalie hand: the keys that run across the goal slide, the other pair kicks.
    const ad = has('KeyD') - has('KeyA'), ws = has('KeyS') - has('KeyW'), gs = across ? ws * g : ad, gk = across ? ad : ws;
    if (gs) { this.pos[3] += gs * 34 * dt; this.gTouch = now; }
    if (gk && !this.kickHeld) this.kick(); this.kickHeld = !!gk;
    if (this.opt.autog && live && !gs && now - this.gTouch > 700) {
      const want = b.z * 7.5 / Math.max(7.5, b.x + 38) + 0.7; this.pos[3] += clamp(want - this.pos[3], -26 * dt, 26 * dt);
    }
    this.pos[3] = clamp(this.pos[3], RODS[3].min, RODS[3].max);
    this.kickT -= dt; this.ang[3] = this.goalieHome + (this.kickT > 0.1 ? this.kickD * 1.75 : 0);

    let bits = 0; for (const k in this.pulse) if (this.pulse[k] > 0) { bits |= +k; this.pulse[k] -= dt * 60; }
    for (let i = 0; i < NR; i++) { this.out[i * 2] = Math.round(this.pos[i] * POS_Q); this.out[i * 2 + 1] = Math.round(this.ang[i] * ANG_Q); }
    this.out[IN_LEN - 1] = bits;
    return this.out;
  }
}
