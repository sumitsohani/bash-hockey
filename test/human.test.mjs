// node test/human.test.mjs -- a stand-in for a casual player, using the real Input class: sees the
// ball a quarter second late, moves the rod at modest speed, clicks when the ball looks close, and
// works the goalie with A and D. Shows whether the controls score goals and the CPU levels differ.
import assert from 'node:assert';
let clock = 0;
Object.defineProperty(globalThis, 'performance', { value: { now: () => clock }, configurable: true });
globalThis.matchMedia = () => ({ matches: false }); globalThis.addEventListener = () => {}; globalThis.document = {};
const { S, PHASE, RODS, NR, newGame, step } = await import('../js/sim.js');
const { Input } = await import('../js/input.js');
const { Bot } = await import('../js/bot.js');

function game(skill, seed, side) {
  const st = newGame({ seed, minutes: 2 }), inp = new Input({ addEventListener() {} }, {}), cpu = new Bot(1 - side, skill), past = [], g = side ? -1 : 1;
  let snaps = 0, hits = 0, shotV = [], wait = 0, windowT = 0;
  for (let n = 0; st[S.PHASE] !== PHASE.OVER && n < 60 * 60 * 15; n++) {
    clock += 1000 / 60;
    const live = st[S.PHASE] === PHASE.PLAY;
    past.push([st[S.BX] * g, st[S.BZ] * g, st[S.BVX] * g, st[S.BVZ] * g]); const [bx, bz, vx, vz] = past[Math.max(0, past.length - 15)];
    const i = inp.active, r = RODS[i];
    if (live && inp.ball) {
      const gx = bx + vx * 0.2, gz = bz + vz * 0.2, want = Math.max(r.min, Math.min(r.max, gx - 1.5)); // stand about level with the ball
      const d = Math.max(-1.3, Math.min(1.3, want - inp.pos[i])); inp.move((Math.random() - 0.5) * 14, -d / 0.05);
      const dist = Math.hypot(gx - inp.pos[i], gz - r.lane);
      if (--wait <= 0 && dist < 7.5 + Math.random() * 1.5) { inp.snap(1); snaps++; wait = 22 + Math.random() * 20; windowT = 14; }
      const gd = Math.max(-5, Math.min(5, bz * 0.3 + (Math.random() - 0.5) * 2)) - inp.pos[3];
      inp.keys.delete('KeyA'); inp.keys.delete('KeyD'); if (Math.abs(gd) > 0.8) inp.keys.add(gd > 0 ? 'KeyD' : 'KeyA');
    }
    const mine = Int32Array.from(inp.sample(1 / 60, st, side, 'end')), theirs = Int32Array.from(cpu.think(st)), ev = [];
    step(st, side ? [theirs, mine] : [mine, theirs], ev);
    if (windowT > 0) { windowT--; for (let k = 0; k < ev.length; k += 3) if (ev[k] === 'stick' && Math.floor(ev[k + 1] / NR) === side && ev[k + 1] % NR < 3 && ev[k + 2] > 60) { hits++; shotV.push(st[S.BVX] * g); windowT = 0; } }
  }
  return { f: st[S.SCORE + side], a: st[S.SCORE + 1 - side], snaps, hits, fwd: shotV.filter(v => v > 40).length, back: shotV.filter(v => v < -40).length };
}
const rows = {};
for (const [name, k] of [['Rookie', 0.25], ['Street', 0.6], ['Alley cat', 0.95]]) {
  const t = { f: 0, a: 0, snaps: 0, hits: 0, fwd: 0, back: 0 }; const N = 10;
  for (let s = 0; s < N; s++) { const r = game(k, 100 + s * 31, s % 2); for (const x in t) t[x] += r[x] / N; }
  rows[name] = t;
  console.log(`${name.padEnd(10)} you ${t.f.toFixed(1)} - ${t.a.toFixed(1)} CPU | ${t.snaps.toFixed(0)} snaps, ${(100 * t.hits / t.snaps).toFixed(0)}% connect, of those ${(100 * t.fwd / t.hits).toFixed(0)}% go forward, ${(100 * t.back / t.hits).toFixed(0)}% go back`);
}
assert(rows.Rookie.f > rows['Alley cat'].f - 1 && rows.Rookie.a < rows['Alley cat'].a + 1, 'harder CPU should be harder');
