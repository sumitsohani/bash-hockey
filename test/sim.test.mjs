// node test/sim.test.mjs  -- physics sanity: trig, reach, determinism, and full CPU-vs-CPU games
import assert from 'node:assert';
import { S, STATE_LEN, NR, RODS, FIELD, BALL_R, STICK, STICK_R, PHASE, TICK_RATE, newGame, step, sincos, neutralInput, POS_Q, ANG_Q } from '../js/sim.js';
import { Bot } from '../js/bot.js';

for (let a = -300; a < 300; a += 0.0371) {
  const [s, c] = sincos(a);
  assert(Math.abs(s - Math.sin(a)) < 1e-7 && Math.abs(c - Math.cos(a)) < 1e-7, `sincos(${a})`);
}
console.log('trig ok');

// Every spot on the asphalt must be reachable by somebody's stick.
{
  const reach = Math.hypot(...STICK[2]) + STICK_R + BALL_R;
  let dead = 0, tot = 0; const where = [];
  for (let x = -33; x <= 33; x += 0.5) for (let z = -23; z <= 23; z += 0.5) {
    const qx = Math.abs(x) - 28, qz = Math.abs(z) - 18;
    if (qx > 0 && qz > 0 && Math.hypot(qx, qz) > 5) continue;
    tot++;
    let ok = false;
    for (const sg of [1, -1]) for (const r of RODS) {
      const lx = sg * x, lz = sg * z;
      if (r.goalie) { const cz = Math.max(r.min, Math.min(r.max, lz)); if (Math.hypot(lx - r.x, lz - cz) < 5.5) ok = true; }
      else { const cx = Math.max(r.min, Math.min(r.max, lx)); if (Math.hypot(lx - cx, lz - r.lane) < reach) ok = true; }
    }
    if (!ok) { dead++; where.push([x, z]); }
  }
  console.log(`reach ${reach.toFixed(2)} cm; unreachable: ${dead}/${tot}`, where.slice(0, 12).join(' | '));
  assert(dead / tot < 0.02);
}

// Snap shot: how fast does a full twist send the ball?
{
  const shot = (rod, at) => { // ball just ahead of the figure on its stick side, blade behind it, then twist through
    const st = newGame(), a = neutralInput(), b = neutralInput(), k = -RODS[rod].stick; st[S.PHASE] = PHASE.PLAY; st[S.CLOCK] = 1e9;
    a[rod * 2] = at * POS_Q; a[rod * 2 + 1] = Math.round(-1.3 * k * ANG_Q); st[S.BX] = 60;
    for (let i = 0; i < 40; i++) { st[S.BX] = at + 1; st[S.BZ] = RODS[rod].lane - 5.8 * k; st[S.BVX] = st[S.BVZ] = 0; step(st, [a, b], []); }
    a[rod * 2 + 1] += Math.round(2.6 * k * ANG_Q);
    let peak = 0;
    for (let i = 0; i < 12; i++) { step(st, [a, b], []); if (st[S.BVX] > 0) peak = Math.max(peak, Math.hypot(st[S.BVX], st[S.BVZ])); }
    return peak;
  };
  const wing = shot(0, 10), defense = shot(1, -10);
  console.log(`twist shot forward: wing ${wing.toFixed(0)} cm/s, defenseman ${defense.toFixed(0)} cm/s`);
  assert(wing > 120 && Math.abs(wing - defense) < 1, 'the defenseman is an exact mirror image');
}

// Rules from the manual.
{
  const hold = [neutralInput(), neutralInput()], run = (st, until) => { const all = []; for (let i = 0; i < 60 * 300; i++) { const ev = []; step(st, hold, ev); for (let k = 0; k < ev.length; k += 3) all.push(ev[k] + ev[k + 1]); if (until(st, all)) break; } return all; };
  const at = (period, score, x, z, vx = 0, vz = 0) => { const st = newGame({ seed: 9 }); st[S.PHASE] = PHASE.PLAY; st[S.PERIOD] = period; st[S.SCORE] = score[0]; st[S.SCORE + 1] = score[1]; [st[S.BX], st[S.BZ], st[S.BVX], st[S.BVZ]] = [x, z, vx, vz]; return st; };
  let st = at(1, [0, 0], 0, 23, 0, 40); const c0 = st[S.CLOCK], ev = run(st, s => s[S.TICK] > 5 && s[S.PHASE] === PHASE.PLAY);
  assert(ev[0] === 'sewer1' && ev.some(e => e.startsWith('chimney')) && c0 - st[S.CLOCK] > 120, 'sewer out: new ball, clock keeps running');
  st = at(1, [0, 0], 0, 20, 0, 200); assert(!run(st, s => s[S.TICK] > 12).includes('sewer1'), 'a fast ball skips over the sewer');
  st = at(1, [0, 0], 0, 0); st[S.CLOCK] = 3; st[S.PHASE] = PHASE.DROP; st[S.PT] = 90; st[S.RUN] = 1; assert(run(st, s => s[S.PHASE] === PHASE.BREAK).includes('period1'), 'a period can end while the ball is in the sewer');
  st = at(2, [1, 0], 35.5, 0); assert(run(st, (s, all) => all.some(e => e.startsWith('chimney'))).includes('chimney1'), 'the team scored on drops the next ball');
  st = at(3, [2, 2], 12, 22); st[S.CLOCK] = 5; run(st, s => s[S.PERIOD] === 4); assert.equal(st[S.CLOCK], 120 * TICK_RATE, 'level after three: two minutes of overtime');
  st = at(4, [2, 2], 12, 22); st[S.CLOCK] = 5; assert(run(st, s => s[S.PHASE] === PHASE.OVER).includes('over-1'), 'overtime can run out: a tie');
  st = at(4, [2, 2], 35.5, 0); st[S.CLOCK] = 900; assert(run(st, s => s[S.PHASE] === PHASE.OVER).includes('over0'), 'or end with a goal');
  console.log('rules ok');
}

function play(seed, skillA, skillB, minutes = 2, onTick) {
  const st = newGame({ seed, minutes }), A = new Bot(0, skillA), B = new Bot(1, skillB);
  const stats = { goals: 0, hits: 0, bangs: 0, sewers: 0, stuck: 0, ticks: 0, max: 0, outside: 0, posts: 0, play: 0 };
  while (st[S.PHASE] !== PHASE.OVER && stats.ticks < 60 * 60 * 20) {
    const ev = [];
    const ia = Int32Array.from(A.think(st)), ib = Int32Array.from(B.think(st));
    step(st, [ia, ib], ev);
    onTick?.(ia, ib, st);
    stats.ticks++;
    if (st[S.PHASE] === PHASE.PLAY) stats.play++;
    for (let i = 0; i < ev.length; i += 3) {
      if (ev[i] === 'goal') stats.goals++; if (ev[i] === 'stick') stats.hits++; if (ev[i] === 'bang') stats.bangs++; if (ev[i] === 'sewer') stats.sewers++; if (ev[i] === 'post') stats.posts++;
    }
    const v = Math.hypot(st[S.BVX], st[S.BVZ]); stats.max = Math.max(stats.max, v);
    if (st[S.PHASE] === PHASE.PLAY) {
      if (v < 6) stats.stuck++;
      if (Math.abs(st[S.BX]) > FIELD.netBack || Math.abs(st[S.BZ]) > FIELD.hz + FIELD.bank) stats.outside++;
    }
    for (let i = 0; i < STATE_LEN; i++) if (!Number.isFinite(st[i])) throw new Error('NaN at ' + i);
  }
  return { st, stats };
}

for (const [a, b] of [[0.6, 0.6], [0.9, 0.9], [0.9, 0.3]]) {
  let g = [0, 0], tot = null;
  for (let s = 1; s <= 6; s++) {
    const { st, stats } = play(s * 7919, a, b);
    g[0] += st[S.SCORE]; g[1] += st[S.SCORE + 1];
    tot = tot ? Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, k === 'max' ? Math.max(v, tot[k]) : v + tot[k]])) : stats;
  }
  assert.equal(tot.outside, 0, 'ball left the table');
  console.log(`skill ${a} v ${b}: avg score ${(g[0] / 6).toFixed(1)}-${(g[1] / 6).toFixed(1)}, stick hits/min ${(tot.hits / (tot.play / 3600)).toFixed(0)}, idle ball ${(100 * tot.stuck / tot.play).toFixed(1)}%, bangs/game ${(tot.bangs / 6).toFixed(1)}, sewers/game ${(tot.sewers / 6).toFixed(1)}, posts/game ${(tot.posts / 6).toFixed(1)}, top speed ${tot.max.toFixed(0)}`);
}

// Determinism: replaying recorded inputs gives bit-identical state.
{
  const log = [];
  const { st } = play(42, 0.7, 0.7, 1, (a, b) => log.push([a, b]));
  const again = newGame({ seed: 42, minutes: 1 });
  const t0 = performance.now();
  for (const i of log) step(again, i, []);
  const ms = performance.now() - t0;
  assert.deepEqual(Buffer.from(again.buffer), Buffer.from(st.buffer));
  console.log(`replay identical over ${log.length} ticks; ${(1000 * ms / log.length).toFixed(1)} us per tick`);
}
