// node test/net.test.mjs -- two Sessions over a simulated bad connection must stay identical,
// announce the same goals once each, and survive dropped links.
import assert from 'node:assert';
let clock = 0;
Object.defineProperty(globalThis, 'performance', { value: { now: () => clock }, configurable: true });
const { S, STATE_LEN, PHASE, BTN, newGame } = await import('../js/sim.js');
const { Session } = await import('../js/session.js');
const { Bot } = await import('../js/bot.js');

function match({ name, lag, jitter, stall = 0, hz = [60, 60], late = 0, minutes = 0.5, seed = 5 }) {
  const wire = [], ends = [], log = [[], []], rolls = [], jumps = [];
  const post = to => buf => { const hold = stall && Math.random() < stall ? 250 : 0; wire.push({ at: clock + lag + Math.random() * jitter + hold, to, buf: buf.slice(0) }); };
  const state = newGame({ seed, minutes, wait: true }), bots = [new Bot(0, 0.7), new Bot(1, 0.7)];
  for (const s of [0, 1]) ends.push(new Session({ side: s, state: JSON.parse(JSON.stringify([...state])), epoch: 9, send: post(1 - s), onEvent: (t, a) => log[s].push(t === 'goal' || t === 'period' || t === 'over' || t === 'start' ? t + a : null) }));
  const next = [0, late], last = [0, late], view = [0, 1].map(() => new Float64Array(STATE_LEN)), seen = [null, null];
  let checks = 0, stalls = 0;
  for (clock = 0; clock < 400000; clock += 1) {
    for (let i = wire.length - 1; i >= 0; i--) if (wire[i].at <= clock) { const m = wire.splice(i, 1)[0]; ends[m.to].receive(m.buf); }
    for (const s of [0, 1]) if (clock >= next[s]) {
      const e = ends[s], dt = (clock - last[s]) / 1000; last[s] = clock; next[s] += 1000 / hz[s] * (0.8 + Math.random() * 0.4);
      const inp = Int32Array.from(bots[s].think(e.st)); if (e.st[S.PHASE] === PHASE.PRE) inp[8] |= e.tick % 40 < 5 ? BTN.READY : 0; if (e.st[S.PHASE] === PHASE.OVER) inp[8] = 0;
      e.rtt = lag * 2 + jitter; e.rolled = 0; e.advance(dt, inp); rolls.push(e.rolled); if (e.stalled) stalls++;
      e.current(view[s]); if (seen[s] && e.st[S.PHASE] === PHASE.PLAY && clock % 7 === 0) jumps.push(Math.hypot(view[s][S.BX] - seen[s][0], view[s][S.BZ] - seen[s][1]) - 340 * dt); seen[s] = [view[s][S.BX], view[s][S.BZ]];
    }
    if (clock % 500 === 0) { const d = ends[0].digest(); if (d) { const h = ends[1].hashAt(d[0]); if (h !== null) { assert.equal(h, d[1], `${name}: drift at tick ${d[0]}`); checks++; } } }
    if (log.every(l => l.some(x => x?.startsWith('over')))) break;
  }
  const clean = log.map(l => l.filter(Boolean));
  assert.deepEqual(clean[0], clean[1], name + ': both sides hear the same story');
  assert(clean[0].at(-1).startsWith('over'), name + ': game finished');
  assert(checks > 10);
  rolls.sort((a, b) => a - b);
  console.log(`${name.padEnd(26)} ${checks} state checks equal, ${clean[0].filter(x => x.startsWith('goal')).length} goals agreed, rewind median ${rolls[rolls.length >> 1]} p99 ${rolls[(rolls.length * 0.99) | 0]} ticks, stalled frames ${stalls}, ball jumps ${jumps.filter(j => j > 3).length}/${jumps.length}, clock gap ${Math.abs(ends[0].tick - ends[1].tick)} ticks`);
}
match({ name: 'same city, 15 ms', lag: 8, jitter: 4 });
match({ name: 'cross country, 70 ms', lag: 35, jitter: 10, late: 40 });
match({ name: 'overseas, 180 ms', lag: 90, jitter: 25, late: 100 });
match({ name: 'bad wifi, 60 ms + stalls', lag: 30, jitter: 40, stall: 0.02 });
match({ name: '144 Hz v 30 Hz', lag: 20, jitter: 10, hz: [144, 30], late: 300 });
for (let i = 0; i < +(process.argv[2] || 0); i++) match({ name: 'random ' + i, lag: Math.random() * 120, jitter: Math.random() * 60, stall: Math.random() * 0.03, hz: [30 + Math.random() * 114, 30 + Math.random() * 114], late: Math.random() * 400, seed: 1000 + i });

// Losing the link and coming back: the host re-deals its settled state and play goes on in step.
{
  const st = newGame({ seed: 3, minutes: 1 }), mk = (s, state, epoch, out) => new Session({ side: s, state, epoch, send: b => out.push(b.slice(0)), onEvent: () => {} });
  let q = [[], []], e = [0, 1].map(s => mk(s, st, 1, q[1 - s])); const bots = [new Bot(0), new Bot(1)];
  const run = (ms, linked) => { for (const end = clock + ms; clock < end; clock += 16) for (const s of [0, 1]) { if (linked) q[s].splice(0).forEach(b => e[s].receive(b)); else q[s].length = 0; e[s].advance(0.016, Int32Array.from(bots[s].think(e[s].st))); } };
  run(9000, true); run(3000, false);
  assert(e[0].stalled > 0 && e[1].stalled > 0, 'both wait when the link is gone');
  const deal = JSON.parse(JSON.stringify([...e[0].settled()])), old = q; q = [[], []]; e = [0, 1].map(s => mk(s, deal, 2, q[1 - s]));
  old.flat().forEach(b => e[0].receive(b)); run(8000, true);
  const d = e[0].digest(); assert(d && d[0] > deal[S.TICK] && e[1].hashAt(d[0]) === d[1], 'in step after a rejoin');
  for (const junk of [new ArrayBuffer(0), new ArrayBuffer(7), new Int32Array([2, 0, 99999, 0, 0, 0]).buffer, 'x', null]) e[0].receive(junk);
  console.log('rejoin ok, junk packets ignored');
}
