// Rooms and the wire. A room is just an agreed name on the free public PeerJS matchmaker: whoever
// opens the name first hosts it, the next person to open it joins. After that the two browsers talk
// directly (WebRTC), so there is no game server to run.
const PREFIX = 'bash95-hockey-v1-';
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
// These help two home networks find each other. PeerJS's own free relays no longer answer (checked
// 2026-12-24), so a pair of very strict networks cannot connect. To cover them too, add a TURN server
// here: { urls: 'turn:host:3478', username: '...', credential: '...' }.
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] };
const LOBBIES = 6; // "Find a game" tries these shared rooms in order

export const newCode = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), n => LETTERS[n % LETTERS.length]).join('');
export const cleanCode = s => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);

// Dev knobs, e.g. ?lag=80&jitter=30 adds a delay to everything this side sends.
const q = new URLSearchParams(location.search), LAG = +(q.get('lag') || 0), JITTER = +(q.get('jitter') || 0);

export class Room {
  // on: { status(text), open(isHost), message(data), closed(), failed(kind) }
  constructor(code, on, lobby) { this.code = code; this.on = on; this.lobby = lobby; this.n = 1; this.dead = false; this.peer = null; this.conn = null; this.enter(); }

  get id() { return PREFIX + (this.lobby ? 'open-' + this.n : this.code); }

  enter() { // claim the name, or join whoever already has it
    if (this.dead) return;
    this.drop();
    const p = this.peer = new Peer(this.id, { debug: 0, config: ICE });
    p.on('open', () => { if (p === this.peer) { this.isHost = true; this.on.status('waiting'); } });
    p.on('connection', c => {
      if (this.conn && this.conn.open) { c.on('open', () => { c.send(JSON.stringify({ t: 'full' })); setTimeout(() => c.close(), 400); }); return; }
      this.wire(c, true);
    });
    p.on('disconnected', () => { if (p === this.peer && !this.dead && !p.destroyed) setTimeout(() => { if (p === this.peer && !p.destroyed && p.disconnected) p.reconnect(); }, 1500); });
    p.on('error', e => {
      if (p !== this.peer || this.dead) return;
      if (e.type === 'unavailable-id') this.join();
      else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) { if (!this.conn?.open) { this.on.status('offline'); this.later(4000); } }
      else if (e.type === 'browser-incompatible') this.on.failed('browser');
    });
  }

  join() {
    this.drop();
    const p = this.peer = new Peer({ debug: 0, config: ICE });
    this.isHost = false; this.on.status('joining');
    p.on('open', () => { if (p === this.peer) this.wire(p.connect(this.id, { reliable: false, serialization: 'raw' }), false); });
    p.on('error', e => {
      if (p !== this.peer || this.dead) return;
      if (e.type === 'peer-unavailable') this.later(600); // they just left: try to claim the room instead
      else if (!this.conn?.open) { this.on.status('offline'); this.later(4000); }
    });
    clearTimeout(this.joinT);
    this.joinT = setTimeout(() => { if (p === this.peer && !this.conn?.open && !this.dead) { this.on.status('stuck'); this.later(500); } }, 15000);
  }

  later(ms) { clearTimeout(this.retry); this.retry = setTimeout(() => this.enter(), ms); }

  wire(c, host) {
    let up = false, seen = performance.now(), beat;
    const lost = () => { clearInterval(beat); if (this.conn !== c) return; this.conn = null; c.close(); if (this.dead) return; if (up) this.on.closed(); if (!host) this.later(700); };
    this.conn = c;
    c.on('open', () => {
      if (this.conn !== c) return;
      up = true; clearTimeout(this.joinT); if (c.dataChannel) c.dataChannel.binaryType = 'arraybuffer';
      this.on.open(host);
      beat = setInterval(() => { if (performance.now() - seen > 7000) lost(); else this.send({ t: 'hb' }); }, 1000);
    });
    c.on('data', d => {
      if (this.conn !== c) return;
      seen = performance.now();
      if (typeof d !== 'string') { this.on.message(d); return; }
      let m; try { m = JSON.parse(d); } catch { return; } if (!m) return;
      if (m.t === 'full') { this.conn = null; up = false; clearInterval(beat); c.close(); if (this.lobby && this.n < LOBBIES) { this.n++; this.later(50); } else { this.dead = true; this.drop(); this.on.failed('full'); } }
      else if (m.t === 'bye') { lost(); } else if (m.t !== 'hb') this.on.message(m);
    });
    c.on('close', lost); c.on('error', lost);
  }

  send(m) { // objects go as JSON, ArrayBuffers as they are
    const c = this.conn; if (!c || !c.open) return;
    const d = m instanceof ArrayBuffer ? m : JSON.stringify(m), go = () => { try { if (c.open) c.send(d); } catch { /* closing */ } };
    if (LAG || JITTER) setTimeout(go, LAG + Math.random() * JITTER); else go();
  }

  drop() { clearTimeout(this.retry); clearTimeout(this.joinT); const p = this.peer; this.peer = null; this.conn = null; if (p) try { p.destroy(); } catch { /* already gone */ } }

  async route() { // 'direct' or 'relay', for the connection read-out
    const pc = this.conn?.peerConnection; if (!pc?.getStats) return '';
    const s = await pc.getStats(); let pair; s.forEach(r => { if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') pair = r; });
    return pair ? (s.get(pair.localCandidateId)?.candidateType === 'relay' || s.get(pair.remoteCandidateId)?.candidateType === 'relay' ? 'relay' : 'direct') : '';
  }

  leave() { this.send({ t: 'bye' }); this.dead = true; setTimeout(() => this.drop(), 250); }
}
