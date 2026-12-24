// The table: a fixed-step, fully deterministic simulation of the toy.
//
// Both players run this same code on the same inputs, so it may only use + - * / and
// Math.sqrt / floor / round / abs / min / max (identical in every browser). Math.sin and friends
// differ between engines, so sincos() below is hand-rolled. All state lives in one Float64Array,
// which makes saving and rewinding for rollback a single copy.
//
// Units: centimetres, seconds, radians. x runs goal to goal, z runs building (-) to front wall (+).
// Angles grow clockwise seen from above. Each team works in its own frame, attacking +x;
// the Yard Dogs' frame is the Crows' frame turned 180 degrees.

export const TICK_RATE = 60;
const SUB = 8;
const DT = 1 / (TICK_RATE * SUB);

export const FIELD = {
  hx: 33, hz: 23, r: 5,        // dark asphalt: half-sizes and corner radius
  bank: 3,                     // sloped beige curb between asphalt and brick wall
  goalHalf: 7.5, goalLine: 34, netBack: 41,
};
export const BALL_R = 0.85;

// Rods, in team-local coordinates, as the toy's manual sets them out: two wings up by the other goal, one
// defenseman in front of your own. In the order the handles sit, left to right, which is also the input
// and state order. stick: the side it is held on, -1 left, 1 right.
export const RODS = [
  { name: 'Left wing', lane: -14.5, min: 6.5, max: 25, home: 13, stick: -1 },
  { name: 'Defense', lane: 0, min: -17.3, max: -5.8, home: -8, stick: 1 },
  { name: 'Right wing', lane: 14.5, min: 6.5, max: 25, home: 13, stick: -1 },
  { name: 'Goalie', goalie: true, x: -31.2, min: -5, max: 5, home: 0 },
];
export const NR = RODS.length;

// Colliders in the figure's own frame: [forward, right], for a stick held on the left. The defenseman is the mirror image.
export const STICK = [[2.6, -1.5], [4.9, -2.9], [7.1, -3.5]];
export const STICK_R = 0.34;
export const BLADE_ANGLE = Math.atan2(3.2, 6); // from straight ahead to the blade's middle; times rod.stick for the direction
const BODY = [[0, 0, 1.2], [-2.5, 0.9, 0.75]];
export const GOALIE_PADS = [[0.3, -2.45], [0.3, 2.45]];
export const GOALIE_PADS_R = 0.8;
export const GOALIE_STICK = [[1.9, 0.2], [1.9, -4.3]];
export const GOALIE_STICK_R = 0.36;

export const PHASE = { PRE: 0, DROP: 1, PLAY: 2, GOAL: 3, BREAK: 4, OVER: 5 };
export const BTN = { BANG: 1, TIMEOUT: 2, READY: 4 };

// Input: 9 int32 per team per tick = 4 rods x (slide target /256 cm, twist target /1024 rad) + buttons
export const IN_LEN = 9;
export const POS_Q = 256, ANG_Q = 1024;

// State layout
export const S = {
  TICK: 0, RNG: 1, PHASE: 2, PT: 3, CLOCK: 4, PERIOD: 5, SCORE: 6 /*7*/, PAUSED: 8, READY: 9 /*10*/,
  PREV: 11 /*12*/, BANGCD: 13, STUCK: 14, INNET: 15, LAST: 16, PLEN: 17, SCORER: 18, UNPAUSE: 19,
  BX: 20, BZ: 21, BVX: 22, BVZ: 23, RUN: 24, DROPPER: 25, // RUN: the clock runs during this drop
  ROD: 32, // 8 rods x [pos, vel, angle, angular vel]
};
export const STATE_LEN = S.ROD + 8 * 4;

const VMAX = 235, VACC = 9000, VK = 30;
const WMAX = 31, WACC = 1300, WK = 30;
const BALL_VMAX = 340;
const ROLL = 13, DRAG = 0.42;
const BANK_ACC = 230;
const DROP_T = 95;                 // ticks from the tower to the street
const OVERTIME = 2 * 60 * TICK_RATE;
export const SEWER = 2.2;          // half-width of the open slots midway along both long walls

const HALF_PI = Math.PI / 2;
const sc = [0, 0];
export function sincos(a) { // -> [sin, cos], same bits in every engine
  const k = Math.round(a / HALF_PI), r = a - k * HALF_PI, q = r * r;
  const s = r * (1 - q / 6 * (1 - q / 20 * (1 - q / 42 * (1 - q / 72 * (1 - q / 110)))));
  const c = 1 - q / 2 * (1 - q / 12 * (1 - q / 30 * (1 - q / 56 * (1 - q / 90 * (1 - q / 132)))));
  const m = ((k % 4) + 4) % 4;
  if (m === 0) { sc[0] = s; sc[1] = c; } else if (m === 1) { sc[0] = c; sc[1] = -s; }
  else if (m === 2) { sc[0] = -s; sc[1] = -c; } else { sc[0] = -c; sc[1] = s; }
  return sc;
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function rand(st) { // xorshift32 -> [0,1)
  let x = st[S.RNG] | 0;
  x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
  st[S.RNG] = x;
  return (x >>> 0) / 4294967296;
}

export function neutralInput() {
  const a = new Int32Array(IN_LEN);
  for (let i = 0; i < NR; i++) a[i * 2] = RODS[i].home * POS_Q;
  return a;
}

export function newGame({ seed = 1, minutes = 2, wait = false } = {}) { // wait: no first drop until both players are ready
  const st = new Float64Array(STATE_LEN);
  st[S.RNG] = (seed | 0) || 1;
  st[S.PLEN] = Math.round(minutes * 60 * TICK_RATE);
  st[S.PERIOD] = 1;
  st[S.CLOCK] = st[S.PLEN];
  st[S.LAST] = -1; st[S.SCORER] = -1;
  st[S.PHASE] = PHASE.PRE; st[S.PT] = wait ? -1 : 150;
  st[S.BZ] = -60;
  for (let t = 0; t < 2; t++) for (let i = 0; i < NR; i++) st[S.ROD + (t * NR + i) * 4] = RODS[i].home;
  return st;
}

// ---- geometry helpers -------------------------------------------------------------------------

// World position of a figure's pivot, and its facing angle.
export function pivot(st, team, i, out) {
  const o = S.ROD + (team * NR + i) * 4, rod = RODS[i], sgn = team ? -1 : 1;
  const p = st[o];
  let lx, lz;
  if (rod.goalie) { lx = rod.x; lz = p; } else { lx = p; lz = rod.lane; }
  out.x = sgn * lx; out.z = sgn * lz; out.a = st[o + 2] + (team ? Math.PI : 0);
  return out;
}

const pv = { x: 0, z: 0, a: 0 };
let bx, bz, bvx, bvz, events, hitTeam, hitRod;

function capsule(ax, az, cx, cz, rad, px, pz, vx, vz, w, hit, minE = 0) {
  // Ball against a capsule that moves with velocity (vx,vz) and spins w about (px,pz). Returns penetration.
  const ex = cx - ax, ez = cz - az, L = ex * ex + ez * ez;
  let t = L > 0 ? ((bx - ax) * ex + (bz - az) * ez) / L : 0;
  t = clamp(t, 0, 1);
  const qx = ax + ex * t, qz = az + ez * t;
  let nx = bx - qx, nz = bz - qz;
  const d2 = nx * nx + nz * nz, R = rad + BALL_R;
  if (d2 >= R * R) return 0;
  const d = Math.sqrt(d2);
  if (d > 1e-6) { nx /= d; nz /= d; } else { nx = 1; nz = 0; }
  const sx = vx - w * (qz - pz), sz = vz + w * (qx - px);
  const rx = bvx - sx, rz = bvz - sz, vn = rx * nx + rz * nz;
  if (vn < 0) {
    const speed = -vn;
    // Hard cracks bounce, gentle touches cradle: that is what lets you stickhandle a steel ball.
    const e = Math.max(minE, speed < 25 ? 0.05 : speed > 160 ? 0.5 : 0.05 + (speed - 25) * (0.45 / 135));
    const j = (1 + e) * speed;
    bvx += j * nx; bvz += j * nz;
    const tx = rx - vn * nx, tz = rz - vn * nz;
    bvx -= tx * 0.06; bvz -= tz * 0.06;
    if (hit) hit(speed);
  }
  bx = qx + nx * R; bz = qz + nz * R;
  return R - d;
}

function onStick(speed) {
  if (speed > 14) events.push('stick', hitTeam * NR + hitRod, speed);
}
function onBody(speed) {
  if (speed > 14) events.push('body', hitTeam * NR + hitRod, speed);
}
function onPost(speed) {
  if (speed > 32) events.push('post', 0, speed);
}

function hitFigure(st, team, i, live) {
  pivot(st, team, i, pv);
  const dx = bx - pv.x, dz = bz - pv.z;
  if (dx * dx + dz * dz > 100) return 0;
  const o = S.ROD + (team * NR + i) * 4, sgn = team ? -1 : 1, rod = RODS[i];
  let vx = 0, vz = 0;
  if (rod.goalie) vz = sgn * st[o + 1]; else vx = sgn * st[o + 1];
  const w = st[o + 3];
  const [s, c] = sincos(pv.a);
  const X = pv.x, Z = pv.z, m = rod.stick > 0 ? -1 : 1; // m mirrors the figure
  hitTeam = team; hitRod = i;
  let pen = 0;
  const seg = (a, b, r, cb, minE) => {
    const p = capsule(X + a[0] * c - m * a[1] * s, Z + a[0] * s + m * a[1] * c, X + b[0] * c - m * b[1] * s, Z + b[0] * s + m * b[1] * c, r, X, Z, vx, vz, w, live ? cb : null, minE);
    if (p > 0) { st[S.LAST] = team; if (p > pen) pen = p; }
  };
  if (rod.goalie) {
    seg(GOALIE_STICK[0], GOALIE_STICK[1], GOALIE_STICK_R, onStick);
    seg(GOALIE_PADS[0], GOALIE_PADS[1], GOALIE_PADS_R, onBody, 0.45);
  } else {
    seg(STICK[0], STICK[1], STICK_R, onStick);
    seg(STICK[1], STICK[2], STICK_R, onStick);
    for (const b of BODY) seg(b, b, b[2], onBody);
  }
  return pen;
}

function walls(dt) {
  const F = FIELD, ax = Math.abs(bx), az = Math.abs(bz), sx = bx < 0 ? -1 : 1, sz = bz < 0 ? -1 : 1;
  if (ax > F.hx - 2) { // goal frame sides, solid from both directions
    for (let k = -1; k <= 1; k += 2) capsule(sx * (F.hx + 0.4), k * F.goalHalf, sx * F.netBack, k * F.goalHalf, 0.45, 0, 0, 0, 0, 0, dt > 0 ? onPost : null);
  }
  if (ax > F.hx && az < F.goalHalf) {
    if (ax > F.netBack - BALL_R) { // back of the net swallows the ball
      bx = sx * (F.netBack - BALL_R);
      if (bvx * sx > 0) { if (dt > 0 && bvx * sx > 25) events.push('net', sx, bvx * sx); bvx *= -0.12; bvz *= 0.5; }
    }
    return;
  }
  // Distance outside the rounded asphalt, and the outward direction.
  const qx = ax - (F.hx - F.r), qz = az - (F.hz - F.r);
  let d, nx, nz;
  if (qx > 0 && qz > 0) { const l = Math.sqrt(qx * qx + qz * qz); d = l - F.r; nx = sx * qx / l; nz = sz * qz / l; }
  else if (qx > qz) { d = qx - F.r; nx = sx; nz = 0; } else { d = qz - F.r; nx = 0; nz = sz; }
  if (d > 0 && dt > 0) { bvx -= nx * BANK_ACC * dt; bvz -= nz * BANK_ACC * dt; } // curb rolls it back in
  const lim = F.bank - BALL_R * 0.6;
  if (d > lim) {
    bx -= nx * (d - lim); bz -= nz * (d - lim);
    const vn = bvx * nx + bvz * nz;
    if (vn > 0) {
      const e = vn < 30 ? 0.3 : 0.62;
      bvx -= (1 + e) * vn * nx; bvz -= (1 + e) * vn * nz;
      if (dt > 0 && vn > 16) events.push('wall', 0, vn);
    }
  }
}

function moveRods(st, inp) {
  for (let t = 0; t < 2; t++) for (let i = 0; i < NR; i++) {
    const o = S.ROD + (t * NR + i) * 4, rod = RODS[i];
    const tp = clamp(inp[t][i * 2] / POS_Q, rod.min, rod.max), ta = inp[t][i * 2 + 1] / ANG_Q;
    let err = tp - st[o], ae = Math.abs(err);
    let want = Math.min(VMAX, VK * ae, Math.sqrt(1.4 * VACC * ae)) * (err < 0 ? -1 : 1);
    st[o + 1] += clamp(want - st[o + 1], -VACC * DT, VACC * DT);
    st[o] += st[o + 1] * DT;
    if (st[o] < rod.min || st[o] > rod.max) {
      if (Math.abs(st[o + 1]) > 45) events.push('clack', t * NR + i, Math.abs(st[o + 1]));
      st[o] = clamp(st[o], rod.min, rod.max); st[o + 1] = 0;
    }
    err = ta - st[o + 2]; ae = Math.abs(err);
    want = Math.min(WMAX, WK * ae, Math.sqrt(1.4 * WACC * ae)) * (err < 0 ? -1 : 1);
    st[o + 3] += clamp(want - st[o + 3], -WACC * DT, WACC * DT);
    st[o + 2] += st[o + 3] * DT;
  }
}

const back = new Float64Array(8 * 4);

function physics(st, inp, ballLive) {
  for (let n = 0; n < SUB; n++) {
    for (let k = 0; k < 32; k++) back[k] = st[S.ROD + k];
    moveRods(st, inp);
    if (!ballLive) continue;
    bx = st[S.BX]; bz = st[S.BZ]; bvx = st[S.BVX]; bvz = st[S.BVZ];
    const v = Math.sqrt(bvx * bvx + bvz * bvz);
    if (v > 0) {
      const nv = Math.max(0, v - (ROLL + DRAG * v) * DT);
      bvx *= nv / v; bvz *= nv / v;
    }
    bx += bvx * DT; bz += bvz * DT;
    for (let t = 0; t < 2; t++) for (let i = 0; i < NR; i++) hitFigure(st, t, i, true);
    walls(DT);
    // Pinned between a stick and something solid? The ball wins and the rod stalls, like in your hand.
    for (let t = 0; t < 2; t++) for (let i = 0; i < NR; i++) {
      if (hitFigure(st, t, i, false) > 0.02) {
        walls(0);
        if (hitFigure(st, t, i, false) > 0.05) {
          const o = (t * NR + i) * 4;
          st[S.ROD + o] = back[o]; st[S.ROD + o + 1] *= 0.2;
          st[S.ROD + o + 2] = back[o + 2]; st[S.ROD + o + 3] *= 0.2;
          walls(0);
        }
      }
    }
    const v2 = bvx * bvx + bvz * bvz;
    if (v2 > BALL_VMAX * BALL_VMAX) { const k = BALL_VMAX / Math.sqrt(v2); bvx *= k; bvz *= k; }
    st[S.BX] = bx; st[S.BZ] = bz; st[S.BVX] = bvx; st[S.BVZ] = bvz;
  }
}

// A new ball goes down that team's tower, after an optional wait.
function startDrop(st, team, wait = 0) {
  st[S.PHASE] = PHASE.DROP; st[S.PT] = DROP_T + 1 + wait; st[S.DROPPER] = team; st[S.RUN] = 0;
  st[S.BX] = 0; st[S.BZ] = -60; st[S.BVX] = 0; st[S.BVZ] = 0;
  st[S.STUCK] = 0; st[S.INNET] = 0; st[S.LAST] = -1;
}

const anyone = st => (rand(st) < 0.5 ? 0 : 1);

// One tick off the clock. True if that ended the period.
function runClock(st, ev) {
  if (--st[S.CLOCK] > 0) return false;
  const a = st[S.SCORE], b = st[S.SCORE + 1], over = st[S.PERIOD] > 3 || (st[S.PERIOD] === 3 && a !== b);
  st[S.CLOCK] = 0; st[S.RUN] = 0; st[S.PHASE] = over ? PHASE.OVER : PHASE.BREAK; st[S.PT] = 240;
  if (over) ev.push('over', a === b ? -1 : a > b ? 0 : 1, 0); else ev.push('period', st[S.PERIOD], 0); // -1: a tie
  return true;
}

function bothReady(st, press) {
  for (let t = 0; t < 2; t++) if (press[t] & BTN.READY && !st[S.READY + t]) { st[S.READY + t] = 1; events.push('ready', t, 0); }
  if (!st[S.READY] || !st[S.READY + 1]) return false;
  st[S.READY] = st[S.READY + 1] = 0;
  return true;
}

// Advance one tick. inp = [crowsInput, yardDogsInput]. ev collects [type, a, b] triples (flat).
export function step(st, inp, ev) {
  events = ev;
  st[S.TICK]++;
  const press = [0, 0];
  for (let t = 0; t < 2; t++) { const b = inp[t][8]; press[t] = b & ~st[S.PREV + t]; st[S.PREV + t] = b; }

  const ph = st[S.PHASE];
  if (ph !== PHASE.OVER && (press[0] | press[1]) & BTN.TIMEOUT) {
    st[S.PAUSED] = st[S.PAUSED] ? 0 : 1;
    if (!st[S.PAUSED]) st[S.UNPAUSE] = 45;
    ev.push('timeout', st[S.PAUSED], press[0] & BTN.TIMEOUT ? 0 : 1);
  }
  const frozen = st[S.PAUSED] || st[S.UNPAUSE] > 0;
  if (!st[S.PAUSED] && st[S.UNPAUSE] > 0) st[S.UNPAUSE]--;

  physics(st, inp, !frozen && (ph === PHASE.PLAY || ph === PHASE.GOAL || ph === PHASE.BREAK));
  if (frozen) return;

  if (st[S.BANGCD] > 0) st[S.BANGCD]--;

  if (ph === PHASE.PRE) {
    if (st[S.PT] < 0) { if (bothReady(st, press)) { st[S.PT] = 130; ev.push('go', 0, 0); } }
    else if (--st[S.PT] <= 0) { ev.push('start', st[S.PERIOD], 0); startDrop(st, anyone(st)); }
  } else if (ph === PHASE.DROP) {
    if (st[S.RUN] && runClock(st, ev)) return;
    if (--st[S.PT] === DROP_T) ev.push('chimney', st[S.DROPPER], 0);
    if (st[S.PT] <= 0) {
      st[S.PHASE] = PHASE.PLAY;
      st[S.BX] = 0; st[S.BZ] = -23.5;
      st[S.BVX] = (rand(st) - 0.5) * 9; st[S.BVZ] = 40 + rand(st) * 12; // dies around the middle if nobody touches it
      ev.push('ballout', 0, 0);
    }
  } else if (ph === PHASE.PLAY) {
    const x = st[S.BX], z = st[S.BZ], v2 = st[S.BVX] * st[S.BVX] + st[S.BVZ] * st[S.BVZ];
    const inNet = Math.abs(x) > FIELD.goalLine + BALL_R && Math.abs(z) < FIELD.goalHalf;
    st[S.INNET] = inNet ? st[S.INNET] + 1 : 0;
    if (st[S.INNET] >= 3) {
      const scorer = x > 0 ? 0 : 1;
      st[S.SCORE + scorer]++; st[S.SCORER] = scorer;
      st[S.PHASE] = PHASE.GOAL; st[S.PT] = 210;
      ev.push('goal', scorer, st[S.LAST] === scorer ? 1 : 0);
      return;
    }
    if (Math.abs(x) < SEWER - 0.4 && Math.abs(z) > FIELD.hz + 1.2 && v2 < 50 * 50) { // "sewer out": either team drops it again, the clock keeps running. A fast ball skips over the slot.
      ev.push('sewer', z > 0 ? 1 : -1, 0);
      startDrop(st, anyone(st), 40); st[S.RUN] = 1;
      return;
    }
    // Bang the table: knocks a dead ball loose. Happens by itself if nobody bothers.
    st[S.STUCK] = v2 < 36 ? st[S.STUCK] + 1 : 0;
    const bang = (press[0] | press[1]) & BTN.BANG;
    if ((bang && st[S.BANGCD] <= 0) || st[S.STUCK] > 480) {
      st[S.BANGCD] = 90; st[S.STUCK] = 0;
      ev.push('bang', press[1] & BTN.BANG ? 1 : 0, 0);
      if (v2 < 40 * 40) {
        const l = Math.sqrt(x * x + z * z) + 1, k = 45 + rand(st) * 35;
        st[S.BVX] += -x / l * k + (rand(st) - 0.5) * 60;
        st[S.BVZ] += -z / l * k + (rand(st) - 0.5) * 60;
      }
    }
    runClock(st, ev);
  } else if (ph === PHASE.GOAL) {
    if (--st[S.PT] <= 0) {
      if (st[S.PERIOD] > 3) { st[S.PHASE] = PHASE.OVER; ev.push('over', st[S.SCORER], 0); } // next goal wins
      else startDrop(st, 1 - st[S.SCORER]); // the team that was scored on
    }
  } else if (ph === PHASE.BREAK) {
    if (--st[S.PT] <= 0) {
      st[S.PERIOD]++; st[S.CLOCK] = st[S.PERIOD] <= 3 ? st[S.PLEN] : OVERTIME;
      ev.push('start', st[S.PERIOD], 0); startDrop(st, anyone(st));
    }
  } else if (ph === PHASE.OVER) {
    if (bothReady(st, press)) {
      st[S.SCORE] = st[S.SCORE + 1] = 0; st[S.PERIOD] = 1; st[S.CLOCK] = st[S.PLEN];
      st[S.PHASE] = PHASE.PRE; st[S.PT] = 120; st[S.BZ] = -60;
      ev.push('rematch', 0, 0);
    }
  }
}
