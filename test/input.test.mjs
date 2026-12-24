// node test/input.test.mjs -- changing rods: key order, reaching, trackpad swipes that coast, mouse wheel notches.
import assert from 'node:assert';
let clock = 1e4; const on = {};
Object.defineProperty(globalThis, 'performance', { value: { now: () => clock }, configurable: true });
globalThis.matchMedia = () => ({ matches: false }); globalThis.document = {}; globalThis.addEventListener = (t, f) => { on[t] = f; };
const { Input, HANDLES } = await import('../js/input.js'), { S, PHASE, newGame } = await import('../js/sim.js');
const [LEFT, MID, RIGHT] = HANDLES, el = {}, inp = new Input({ addEventListener: (t, f) => { el[t] = f; } }, {}); inp.on = true;
const key = code => { on.keydown({ code, target: {}, preventDefault() {} }); on.keyup({ code }); };
const from = i => { clock += 5000; inp.reset(); inp.active = i; };

for (let n = 0; n < 3; n++) { key('Digit' + (n + 1)); assert.equal(inp.active, HANDLES[n]); }
from(LEFT); key('KeyE'); assert.equal(inp.active, MID); key('KeyE'); assert.equal(inp.active, RIGHT); key('KeyE'); assert.equal(inp.active, RIGHT, 'stops at the end');
key('KeyQ'); assert.equal(inp.active, MID); from(RIGHT); key('Tab'); assert.equal(inp.active, LEFT, 'Tab goes round');

// A trackpad swipe builds up, then coasts and fades for about a second. fingers: 1 = right, -1 = left (natural scrolling).
const swipe = (fingers, peak, coast = 60) => {
  for (let i = 0; i < 8 + coast; i++) {
    clock += 16; const m = i < 8 ? peak * (i + 1) / 8 : peak * 0.93 ** (i - 7), d = -fingers * Math.max(1, Math.round(m));
    el.wheel({ deltaX: d, deltaY: 0, deltaMode: 0, wheelDeltaX: -3 * d, wheelDeltaY: 0, preventDefault() {} });
  }
};
for (const peak of [10, 30, 80, 200]) {
  from(LEFT); swipe(1, peak); assert.equal(inp.active, MID, `one swipe is one rod at strength ${peak}`);
  from(RIGHT); swipe(-1, peak); assert.equal(inp.active, MID, `and to the left at strength ${peak}`);
}
from(LEFT); swipe(1, 60, 14); swipe(1, 60); assert.equal(inp.active, RIGHT, 'a second push while the first still coasts counts');
from(MID); swipe(1, 60, 14); swipe(-1, 60); assert.equal(inp.active, MID, 'there and back');
const notch = (d, raw) => { clock += 200; el.wheel({ deltaX: 0, deltaY: d, deltaMode: 0, wheelDeltaX: 0, wheelDeltaY: raw, preventDefault() {} }); };
from(LEFT); notch(4.0002, -120); assert.equal(inp.active, MID, 'one slow notch on a Mac mouse');
notch(100, -120); assert.equal(inp.active, RIGHT, 'one notch elsewhere'); notch(-100, 120); assert.equal(inp.active, MID);

// The rods switch by themselves just as you reach the same way: you end up one over, not two.
from(LEFT); const st = newGame(); st[S.PHASE] = PHASE.PLAY; st[S.BX] = 15; st[S.BZ] = 14.5;
inp.sample(1 / 60, st, 0, 'end'); assert.equal(inp.active, MID, 'switched by itself');
clock += 100; key('KeyE'); assert.equal(inp.active, MID, 'not one too far'); key('KeyE'); assert.equal(inp.active, RIGHT);
console.log('rod changing ok');
