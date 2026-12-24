// CPU opponent for warm-up. It plays through the same inputs a person does: slide and twist
// targets for its four rods. It works in its own frame (attacking +x), so it can play either side.
import { S, NR, RODS, PHASE, BTN, POS_Q, ANG_Q, IN_LEN, BLADE_ANGLE, FIELD, neutralInput } from './sim.js';

const wrap = a => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;

export class Bot {
  constructor(team, skill = 0.6) {
    this.team = team; this.skill = skill;
    this.pos = RODS.map(r => r.home); this.ang = [0, 0, 0, 0];
    this.swing = null; this.cool = 0; this.wander = 0; this.t = 0; this.gz = 0; this.aimZ = 0;
    this.out = neutralInput(); this.seen = [];
  }

  think(st) {
    this.t++;
    const sg = this.team ? -1 : 1, k = this.skill;
    // Weaker players see the ball late, hesitate longer and shoot wilder.
    this.seen.push([sg * st[S.BX], sg * st[S.BZ], sg * st[S.BVX], sg * st[S.BVZ]]);
    if (this.seen.length > 1 + Math.round((1 - k) * 22)) this.seen.shift();
    const [bx, bz, vx, vz] = this.seen[0];
    const rod = i => S.ROD + (this.team * NR + i) * 4;
    let buttons = 0;
    const live = st[S.PHASE] === PHASE.PLAY;
    if (this.cool > 0) this.cool--;

    // Goalie: sit on the line between ball and goal, with a lag that shrinks with skill.
    if (this.t % 30 === 1) this.wander = (Math.random() - 0.5) * (1 - k) * 5;
    if (live) {
      let want;
      const gx = RODS[3].x;
      if (vx < -60) want = bz + vz * (gx - bx) / vx; // shot coming: go to where it crosses
      else want = bz * 7.5 / Math.max(7.5, bx + 38);
      want = Math.max(-5, Math.min(5, want + 0.7 + this.wander)); // stick is on the left, so shade right
      const max = 0.12 + k * 0.75;
      this.gz += Math.max(-max, Math.min(max, want - this.gz));
      const dx = bx - gx, dz = bz - st[rod(3)];
      if (dx < 4.5 && dx > 0.8 && Math.abs(dz) < 6 && Math.abs(vx) < 40 && this.t % 40 < 12) this.ang[3] = dz < 0 ? 1.7 : -1.7;
      else this.ang[3] = 0;
    } else { this.gz *= 0.95; this.ang[3] = 0; }
    this.pos[3] = this.gz;

    // Skaters: find a rod that can sweep the ball forward, wind up, swing.
    if (this.swing) {
      const w = this.swing;
      this.ang[w.i] = w.to;
      if (--w.t <= 0) { this.swing = null; this.cool = 5 + Math.round((1 - k) * (18 + 60 * Math.random())); }
    } else if (live) {
      const lead = 0.05;
      const px = bx + vx * lead, pz = bz + vz * lead;
      if (this.t % 45 === 0) this.aimZ = (Math.random() - 0.5) * 2 * (FIELD.goalHalf - 1 + (1 - k) * 18);
      let best = null;
      for (let i = 0; i < 3; i++) {
        const r = RODS[i], dz = pz - r.lane;
        if (Math.abs(dz) > 7.4) continue;
        for (let p = r.min; p <= r.max; p += 0.5) {
          const dx = px - p, R = Math.sqrt(dx * dx + dz * dz);
          if (R < 3.8 || R > 7.2) continue;
          const th = Math.atan2(dz, dx);
          for (const s of [1, -1]) {
            const tx = -s * Math.sin(th), tz = s * Math.cos(th);
            const gx = 34 - px, gz = this.aimZ - pz, gl = Math.hypot(gx, gz);
            const good = (tx * gx + tz * gz) / gl - Math.abs(p - st[rod(i)]) * 0.012 - Math.abs(R - 5.8) * 0.05;
            if (!best || good > best.good) best = { good, i, p, th, s };
          }
        }
      }
      for (let i = 0; i < 3; i++) if (!best || best.i !== i) { // idle rods drift with the ball
        const r = RODS[i];
        const w = Math.max(r.min, Math.min(r.max, px + (i === 0 ? -6 : -5)));
        this.pos[i] += (w - this.pos[i]) * 0.06;
      }
      if (best) {
        const { i, p, th, s } = best;
        const step = 0.45 + k * 1.75;
        this.pos[i] += Math.max(-step, Math.min(step, p - this.pos[i]));
        const cur = st[rod(i) + 2];
        const ready = cur + wrap(th - BLADE_ANGLE - s * 0.95 - cur); // blade waits behind the ball
        this.ang[i] = ready;
        const slow = Math.hypot(vx, vz) < 60 + 120 * k;
        if (this.cool <= 0 && slow && Math.abs(p - st[rod(i)]) < 0.9 && Math.abs(ready - cur) < 0.3)
          this.swing = { i, to: cur + s * (1.9 + Math.random() * 0.9), t: 9 };
      }
      if (st[S.STUCK] > 200 && !best) buttons |= BTN.BANG;
    }
    if (st[S.PHASE] === PHASE.OVER && this.t % 40 < 5) buttons |= BTN.READY;

    for (let i = 0; i < NR; i++) {
      this.out[i * 2] = Math.round(this.pos[i] * POS_Q);
      this.out[i * 2 + 1] = Math.round(this.ang[i] * ANG_Q);
    }
    this.out[IN_LEN - 1] = buttons;
    return this.out;
  }
}
