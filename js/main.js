// Glue: menu, rooms, the frame loop, and turning match events into sound and shouting.
import { S, NR, RODS, PHASE, BTN, STATE_LEN, newGame } from './sim.js';
import { View } from './view.js';
import { Session } from './session.js';
import { Input, isTouch } from './input.js';
import { Room, newCode, cleanCode } from './net.js';
import { Bot } from './bot.js';
import { ToySound } from './audio.js';
import { drawLCD } from './lcd.js';

const VERSION = 2; // bump when the simulation or messages change, so old and new pages do not mix
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const TEAM = ['Crows', 'Yard Dogs'];
const PRIVATE = /^(localhost|127\.|\[::1\])|\.localhost$/.test(location.hostname); // nobody else can open this address
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem('bash.' + k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('bash.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

await Promise.all([document.fonts.load('20px Bangers'), document.fonts.load('20px "Permanent Marker"')]).catch(() => {});
const view = new View($('#table')), sound = new ToySound(), lcd = $('#lcd').getContext('2d');
const input = new Input($('#table'), { picked: showRods, grabbed: () => grabHint(), key: k => ({ KeyC: act.view, KeyM: act.sound, KeyH: act.help })[k]?.() });

let mode = 'menu';            // 'menu' (CPUs play in the background) or 'play'
let session, demo = null;     // the match on the table; demo = CPU standing in for you on the menu
let room = null, online = false, lost = false; // lost = opponent dropped, match on hold
let now0 = '';                // which menu page is up
// A phone held sideways starts in the side view, which fills the screen; each way up remembers its own choice.
const sideways = () => isTouch && innerWidth > innerHeight, cameraKey = () => (sideways() ? 'cameraWide' : 'camera'), camera = () => store.get(cameraKey(), sideways() ? 'side' : 'end');
let mins = store.get('mins', 2), skill = store.get('skill', 0.6), muted = store.get('muted', false), volume = store.get('vol', 0.8);

// ---- pages -------------------------------------------------------------------------------------
function page(name) { // '' = none, just the table
  now0 = name; document.body.classList.toggle('menu', !!name);
  $$('#menu [data-page]').forEach(p => { p.hidden = p.dataset.page !== name; });
  $('#menu').dataset.at = name;
  $('#board').hidden = $('#tools').hidden = mode !== 'play'; $('#rods').hidden = mode !== 'play' || !!name;
  input.on = mode === 'play' && !name;
  if (name && document.pointerLockElement) document.exitPointerLock();
  grabHint();
}
let everLocked = false; // some embedded browsers never allow it; the mouse still works there, so stop asking
function grabHint() { const l = document.pointerLockElement === $('#table'); everLocked ||= l; $('#grab').hidden = isTouch || !input.on || l || (input.grabbed && !everLocked); }
document.addEventListener('pointerlockchange', grabHint); document.addEventListener('pointerlockerror', grabHint);

let callT;
function call(text, sub = '', ms = 1800, cls = '') { // big shout across the table; ms = 0 keeps it up
  const c = $('#call'); clearTimeout(callT); c.className = cls; c.replaceChildren(); if (!text) return;
  const b = document.createElement('b'); b.textContent = text; c.append(b);
  if (sub) { const s = document.createElement('span'); s.textContent = sub; c.append(document.createElement('br'), s); }
  void c.offsetWidth; c.classList.add('on'); if (ms) callT = setTimeout(() => c.classList.remove('on'), ms);
}

// ---- starting and stopping ---------------------------------------------------------------------
const seed = () => (Math.random() * 2 ** 31) | 0 || 1;
function attract() {
  mode = 'menu'; online = lost = false; view.mode = 'menu'; demo = new Bot(0, 0.8);
  session = new Session({ side: 0, state: newGame({ seed: seed(), minutes: 3 }), bot: new Bot(1, 0.8), onEvent: () => {} });
  sound.silence(); sound.setAmbience(false); call(''); $('#net').hidden = true; page('home');
}
function begin(o) {
  mode = 'play'; demo = null; online = !!o.send; lost = false;
  session = new Session({ ...o, onEvent });
  input.reset(); input.adopt(session.st, o.side); input.phase = session.st[S.PHASE];
  view.side = o.side; view.mode = camera(); view.snap = true;
  document.body.dataset.side = o.side; sound.setAmbience(true); $('#net').hidden = !online; $('#net').textContent = '';
  showRods(1); if (session.st[S.PHASE] === PHASE.OVER) overPage(); else page('');
}
function solo() { begin({ side: 0, state: newGame({ seed: seed(), minutes: mins }), bot: new Bot(1, skill) }); call('You are the Crows', 'Attack the far goal', 2300); }

function enterRoom(code, lobby = false) {
  room?.leave(); lost = false;
  const mine = new Room(code, {
    status: s => { if (room === mine && (!online || lost)) waiting(s); },
    open: host => { if (room === mine && host) deal(); },
    message: m => { if (room === mine) onMessage(m); },
    closed: () => { if (room !== mine) return; lost = true; sound.silence(); call('Hang on', 'Lost your opponent. Holding the game for them.', 0); },
    failed: why => {
      if (room !== mine) return; leaveRoom(); attract();
      if (why === 'full') call('Room is full', 'Two players are already in there.', 4500); else call('No luck', 'This browser cannot open a direct connection.', 4500);
    },
  }, lobby);
  room = mine;
  if (!lobby) history.replaceState(null, '', '#' + code);
  $('#bigcode').textContent = lobby ? '· · ·' : code; $('#copy').hidden = lobby;
  waiting('joining'); if (mode !== 'play') page('wait');
}
function waiting(s) {
  const L = room.lobby, text = { joining: L ? 'Looking for someone…' : 'Knocking on the door…', offline: 'Can’t reach the matchmaker. Trying again…', stuck: 'Found the room, but one of your networks is blocking the direct link. Home Wi-Fi works best; office, campus and some mobile networks don’t. Still trying…', waiting: L ? 'First one here. Waiting for an opponent…' : 'Your room is open. Send this to your opponent:' };
  $('#waitmsg').textContent = text[s];
  $('#waitsub').textContent = L ? 'Tell a friend to press “Find a game” too.' : PRIVATE ? 'Heads up: this copy runs on your own computer, so the link only opens here.' : 'The game starts by itself when they open it.';
  if (mode === 'play' && !online) { $('#net').hidden = false; $('#net').textContent = L ? 'Waiting for an opponent' : `Room ${room.code}: waiting for your opponent`; }
}
function leaveRoom() { room?.leave(); room = null; history.replaceState(null, '', location.pathname + location.search); }
function quit() { leaveRoom(); attract(); }

// The room's host deals the match: both sides then start from the very same state.
function deal(quiet = false) {
  const going = online && !!session, side = going ? session.side : 0, epoch = seed();
  const state = Array.from(going ? session.settled() : newGame({ seed: seed(), minutes: mins, wait: true }), v => v + 0);
  if (going && !quiet && state[S.PHASE] === PHASE.PLAY) state[S.UNPAUSE] = 90; // a moment to find your rods again
  room.send({ t: 'start', v: VERSION, side: 1 - side, epoch, state, quiet });
  join(side, state, epoch, quiet);
}
function join(side, state, epoch, quiet) {
  const r = room; begin({ side, state, epoch, send: b => r.send(b) });
  if (quiet) return;
  if (state[S.TICK] > 0) call(room.isHost ? 'They’re back' : 'Welcome back', 'Play on!', 1500);
  else call(`You are the ${TEAM[side]}`, isTouch ? 'Tap the table when you’re ready' : 'Click the table when you’re ready', 0);
  if (document.hidden) { // they went to do something else while waiting
    sound.play('start'); let n = 0;
    const t = setInterval(() => { document.title = n++ % 2 ? 'BASH Hockey' : '● Opponent is here!'; if (!document.hidden || n > 90) { clearInterval(t); document.title = 'BASH Hockey'; } }, 700);
  }
}

let lastSync = 0;
function onMessage(m) {
  if (m instanceof ArrayBuffer) { if (session?.send) session.receive(m); return; }
  if (m.t === 'start') {
    if (m.v !== VERSION) { quit(); call('Different versions', 'Both of you: reload the page.', 6000); return; }
    if (!Array.isArray(m.state) || m.state.length !== STATE_LEN || !m.state.every(Number.isFinite) || (m.side !== 0 && m.side !== 1)) return;
    join(m.side, m.state, m.epoch | 0, !!m.quiet);
  } else if (m.t === 'ping') room.send({ t: 'pong', at: m.at });
  else if (m.t === 'pong') { const r = performance.now() - m.at; if (r >= 0) session.rtt = session.rtt ? session.rtt * 0.7 + r * 0.3 : r; }
  else if (m.t === 'dig' && session?.send && Array.isArray(m.d)) { const h = session.hashAt(m.d[0]); if (h !== null && h !== m.d[1]) { console.warn('drifted at tick', m.d[0]); room.send({ t: 'resync' }); } }
  else if (m.t === 'resync' && room.isHost && performance.now() - lastSync > 3000) { lastSync = performance.now(); deal(true); }
}
setInterval(async () => { // once a second: ping, drift check, read-out
  if (!online || !room || lost) return;
  room.send({ t: 'ping', at: performance.now() });
  if (room.isHost) { const d = session.digest(); if (d) room.send({ t: 'dig', d }); }
  const via = await room.route(); if (online && !lost) $('#net').textContent = `${Math.round(session.rtt)} ms${via === 'relay' ? ' via relay' : ''}`;
}, 1000);

// ---- things that happen in the match -----------------------------------------------------------
const pan = () => Math.max(-0.8, Math.min(0.8, view.mode === 'end' ? session.st[S.BZ] / 30 * (session.side ? -1 : 1) : session.st[S.BX] / 40));
const TABLE = new Set(['stick', 'body', 'wall', 'post', 'net', 'clack']);
function onEvent(type, a, b) {
  const me = session.side, st = session.st;
  if (TABLE.has(type)) {
    sound.play(type, { v: b, pan: pan() });
    if ((type === 'stick' && b > 185 && Math.random() < 0.4) || (type === 'body' && b > 130 && Math.random() < 0.6)) sound.play('grunt');
  } else if (type === 'bang') { sound.play('bang'); view.shake = 2.2; }
  else if (type === 'chimney') sound.play(type, { pan: view.mode === 'side' ? (a ? 0.35 : -0.35) : me ? 0.35 : -0.35 }); // each team has its own tower
  else if (type === 'ballout') sound.play(type);
  else if (type === 'sewer') { sound.play('clack', { v: 120 }); call('In the sewer!', 'New ball, clock still running', 1500); }
  else if (type === 'timeout') { sound.play('timeout'); if (a) call('Time out', `${TEAM[b]} called it. ${isTouch ? 'Tap Time out' : 'Press T'} to play on.`, 0); else call('Play on', '', 900); }
  else if (type === 'ready') { if (a === me) call('Ready', 'Waiting for the other bench…', 0); else sound.play('beep'); }
  else if (type === 'go') call('Drop the ball!', '', 1500);
  else if (type === 'start') { sound.play('horn'); call(a > 3 ? 'Overtime' : `Period ${a}`, a > 3 ? 'Two minutes. Next goal wins.' : '', 1500); }
  else if (type === 'goal') {
    sound.play('goal'); view.shake = 1.6; setTimeout(() => sound.play(a ? 'bark' : 'caw'), 1250);
    call(`${TEAM[a]} score!`, `${st[S.SCORE]} – ${st[S.SCORE + 1]}`, 2600, a ? 'dogs' : 'crows');
  } else if (type === 'period') { sound.play('horn'); call(a === 3 ? 'All square' : `End of period ${a}`, a === 3 ? 'We’re going to overtime' : '', 3000); }
  else if (type === 'over') { sound.play('horn'); if (a >= 0) setTimeout(() => sound.play(a === me ? 'win' : 'lose'), 1900); call(''); overPage(); }
  else if (type === 'rematch') { page(''); call('Rematch!', '', 1500); }
}
function overPage() {
  const a = session.st[S.SCORE + session.side], b = session.st[S.SCORE + 1 - session.side];
  $('#overmsg').textContent = `${a > b ? 'You win' : a < b ? 'You lose' : 'Tie game'}, ${a} – ${b}`;
  $('#again').disabled = false; $('#again').textContent = 'Rematch'; page('over');
}

let lastSec = 0;
function board(st) {
  const s = Math.ceil(st[S.CLOCK] / 60), ph = st[S.PHASE], blink = ph === PHASE.GOAL && Math.floor(st[S.PT] / 14) % 2 === 1;
  const v = {
    a: st[S.SCORE], b: st[S.SCORE + 1], time: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, period: st[S.PERIOD],
    blinkA: blink && st[S.SCORER] === 0, blinkB: blink && st[S.SCORER] === 1, paused: !!st[S.PAUSED] && Math.floor(performance.now() / 450) % 2 === 1,
  };
  if (view.table.setBoard(v)) drawLCD(lcd, 640, 176, v);
  if (mode === 'play' && ph === PHASE.PLAY && s !== lastSec && s <= 10 && s > 0) sound.play('tick');
  lastSec = s;
}

$('#rods').innerHTML = RODS.slice(0, 3).map((r, i) => `<button data-rod="${i}"><kbd>${i + 1}</kbd>${r.name}</button>`).join('') + '<button data-bang><kbd>B</kbd>Bang the table</button>';
function showRods(i) { $$('#rods [data-rod]').forEach(b => b.classList.toggle('on', +b.dataset.rod === i)); }
$('#rods').addEventListener('pointerdown', e => { const b = e.target.closest('button'); if (!b) return; e.preventDefault(); if ('bang' in b.dataset) input.press(BTN.BANG); else input.pick(+b.dataset.rod); });

// ---- the loop ----------------------------------------------------------------------------------
const shown = new Float64Array(STATE_LEN); let then = performance.now(), slow = false;
const onDrain = (x, z) => x * z > 0 && Math.abs(Math.abs(x) - 20.3) < 4.4 && Math.abs(Math.abs(z) - 10.7) < 2.6;
function tick(now, draw) {
  const dt = Math.max(0, Math.min(0.25, (now - then) / 1000)); then = now;
  const held = lost || (mode === 'play' && !online && now0 === 'help'); // reading the controls pauses a CPU game
  if (!held) session.advance(dt, demo ? demo.think(session.st) : input.sample(dt, session.st, session.side, view.mode));
  if (!draw) return;
  const st = session.st; session.current(shown); board(st);
  if (mode === 'play') {
    const live = !held && !st[S.PAUSED] && (st[S.PHASE] === PHASE.PLAY || st[S.PHASE] === PHASE.GOAL);
    sound.roll(live ? Math.hypot(st[S.BVX], st[S.BVZ]) : 0, pan(), live && onDrain(st[S.BX], st[S.BZ]));
    let sl = 0, sp = 0; for (let i = 0; i < NR; i++) { const o = S.ROD + (session.side * NR + i) * 4; sl = Math.max(sl, Math.abs(st[o + 1])); sp = Math.max(sp, Math.abs(st[o + 3])); }
    sound.rods(held ? 0 : sl, held ? 0 : sp);
    const q = online && session.stalled > 0.5; if (q !== slow) { slow = q; if (!lost) call(q ? 'Hang on' : '', 'Waiting for your opponent’s connection…', 0); }
    $('#rods [data-bang]').classList.toggle('hot', st[S.STUCK] > 90);
  }
  view.render(shown, { dt, active: mode === 'play' ? input.active : -1 });
}

// ---- buttons -----------------------------------------------------------------------------------
const act = {
  timeout: () => input.press(BTN.TIMEOUT),
  view: () => { view.mode = view.mode === 'end' ? 'side' : 'end'; store.set(cameraKey(), view.mode); },
  sound: () => { muted = !muted; store.set('muted', muted); applySound(); },
  help: () => page(now0 === 'help' ? (mode === 'play' ? '' : 'home') : 'help'),
  quit,
};
function applySound() { sound.setVolume(muted ? 0 : volume); $('[data-act=sound]').classList.toggle('off', muted); }
for (const t of ['pointerdown', 'keydown']) document.addEventListener(t, () => sound.unlock(), { capture: true }); // browsers want a click first
addEventListener('keydown', e => { if (now0 === 'help' && (e.code === 'Escape' || e.code === 'KeyH')) { e.stopPropagation(); act.help(); } }, { capture: true });
$('#tools').addEventListener('click', e => { const a = e.target.dataset?.act; if (a) { act[a](); e.target.blur(); } });
$('#menu').addEventListener('click', e => { if (e.target.closest('button')) sound.play('beep'); });
$('#create').onclick = () => enterRoom(newCode());
$('#join').onsubmit = e => { e.preventDefault(); const c = cleanCode($('#code').value); if (c.length === 4) enterRoom(c); else $('#code').focus(); };
$('#code').oninput = e => { e.target.value = cleanCode(e.target.value); };
$('#find').onclick = () => enterRoom('', true);
$('#solo').onclick = solo;
$('#warm').onclick = () => { solo(); waiting('waiting'); };
$('#cancel').onclick = $('#leave').onclick = quit;
$('#again').onclick = () => { input.press(BTN.READY); $('#again').disabled = true; $('#again').textContent = online ? 'Waiting for them…' : 'Here we go…'; };
$('#copy').onclick = async () => {
  const b = $('#copy');
  try { await navigator.clipboard.writeText(location.href); b.textContent = 'Copied!'; } catch { prompt('Copy this link:', location.href); }
  setTimeout(() => { b.textContent = 'Copy invite link'; }, 1600);
};
$('#howto').onclick = $('#closehelp').onclick = act.help;
function choice(id, value, save) {
  const all = $$(id + ' button'), mark = v => all.forEach(b => b.setAttribute('aria-checked', +b.dataset.v === v));
  all.forEach(b => { b.setAttribute('role', 'radio'); b.onclick = () => { const v = +b.dataset.v; save(v); mark(v); }; }); mark(value);
}
choice('#mins', mins, v => { mins = v; store.set('mins', v); });
choice('#skill', skill, v => { skill = v; store.set('skill', v); });
input.opt = { sens: store.get('sens', 1), auto: store.get('auto', true), autog: store.get('autog', isTouch) };
$('#sens').value = input.opt.sens; $('#sens').oninput = e => { input.opt.sens = +e.target.value; store.set('sens', input.opt.sens); };
$('#vol').value = volume; $('#vol').oninput = e => { volume = +e.target.value; muted = false; store.set('vol', volume); store.set('muted', false); applySound(); };
for (const k of ['auto', 'autog']) { $('#' + k).checked = input.opt[k]; $('#' + k).onchange = e => { input.opt[k] = e.target.checked; store.set(k, e.target.checked); }; }
const K = k => `<kbd>${k}</kbd>`;
$('#helpbody').innerHTML = '<dl>' + (isTouch ? [
  ['Right side, drag', 'Along the rod pushes and pulls it. Across the rod twists it.'], ['Right side, tap', 'Wrist snap: whips the stick around for a shot.'], ['Left side', 'Drag to slide your goalie, tap to kick the ball away.'],
] : [
  ['Mouse', 'Push and pull to slide the rod. Move sideways to twist it.'], ['Click', 'Wrist snap toward their goal. Right-click snaps the other way.'],
  [K('A') + ' ' + K('D'), `Slide your goalie. ${K('W')} kicks the ball away. In the side view it’s ${K('W')} ${K('S')} and ${K('D')}.`], [`${K('Q')} ${K('E')} or swipe`, 'Reach for the next rod, left or right. Swipe with two fingers on a trackpad, or use the mouse wheel.'], [`${K('1')} ${K('2')} ${K('3')}`, 'Grab a rod by its number on the wall.'],
  [K('B'), 'Bang the table when the ball dies.'], [`${K('T')} ${K('C')} ${K('M')}`, 'Time out, camera, sound.'], ['No mouse?', `Arrow keys work the rod, ${K('space')} snaps.`],
]).map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('') + '</dl>';

let refit; const fit = () => { view.resize(); if (mode === 'play') view.mode = camera(); clearTimeout(refit); refit = setTimeout(() => view.resize(), 250); };
addEventListener('resize', fit); view.resize(); applySound();
addEventListener('pagehide', () => room?.send({ t: 'bye' }));
const invited = () => { const c = cleanCode(location.hash.slice(1)); if (c.length === 4 && c !== room?.code) enterRoom(c); };
attract(); invited(); addEventListener('hashchange', invited);

(function frame() { requestAnimationFrame(frame); tick(performance.now(), true); })();
// Browsers freeze animation in background tabs. A worker's clock keeps an online match alive for the other player.
new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),16)'], { type: 'text/javascript' }))).onmessage = () => { const n = performance.now(); if (online && n - then > 60) tick(n, false); };

if (new URLSearchParams(location.search).has('dev')) window.bash = { get session() { return session; }, get room() { return room; }, view, input, sound, Bot, S, PHASE, tick };
