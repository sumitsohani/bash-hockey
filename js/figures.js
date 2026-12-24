// The eight painted action figures, built from simple solids and merged into one mesh each.
// Figure frame: +x is the way it faces, +z its right, y up, origin at the rod.
import * as THREE from '../vendor/three.min.js';
import { STICK, GOALIE_STICK, RODS } from './sim.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

class Sculpt {
  constructor() { this.parts = []; }
  add(geo, color, m) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute('uv');
    if (m) g.applyMatrix4(m);
    const n = g.attributes.position.count, c = new THREE.Color(color), a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    g.clearGroups();
    this.parts.push(g);
    return this;
  }
  ball(p, r, color, rot) { // ellipsoid; r = number or [x,y,z]
    const s = Array.isArray(r) ? V(...r) : V(r, r, r);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...(rot || [0, 0, 0])));
    return this.add(new THREE.SphereGeometry(1, 20, 14), color, new THREE.Matrix4().compose(p, q, s));
  }
  limb(a, b, ra, rb, color, caps = true) {
    const d = b.clone().sub(a), L = d.length();
    const q = new THREE.Quaternion().setFromUnitVectors(UP, d.normalize());
    this.add(new THREE.CylinderGeometry(rb, ra, L, 14, 1, !caps ? false : true), color, new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, V(1, 1, 1)));
    if (caps) { this.ball(a, ra, color); this.ball(b, rb, color); }
    return this;
  }
  box(p, size, color, rot, r = 0.18) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...(rot || [0, 0, 0])));
    return this.add(new THREE.RoundedBoxGeometry(size[0], size[1], size[2], 2, Math.min(r, ...size.map(s => s * 0.45))), color, new THREE.Matrix4().compose(p, q, V(1, 1, 1)));
  }
  // Flat bar from a to b, w tall and t thick, standing on edge.
  bar(a, b, w, t, color, r = 0.08) {
    const d = b.clone().sub(a), L = d.length();
    const x = d.normalize(), z = V().crossVectors(x, UP).normalize(), y = V().crossVectors(z, x);
    const m = new THREE.Matrix4().makeBasis(x, y, z).setPosition(a.clone().add(b).multiplyScalar(0.5));
    return this.add(new THREE.RoundedBoxGeometry(L, w, t, 2, r), color, m);
  }
  mesh(mat) {
    const m = new THREE.Mesh(THREE.mergeGeometries(this.parts), mat);
    m.castShadow = true; m.receiveShadow = true;
    return m;
  }
}

function head(s, c, o) { // c = centre of the skull, o = look
  const skin = o.skin, shade = new THREE.Color(skin).multiplyScalar(0.8).getHex();
  s.limb(c.clone().add(V(-0.55, -1.5, 0)), c.clone().add(V(-0.15, -0.6, 0)), 0.55, 0.5, skin);
  s.ball(c, [0.92, 1.05, 0.8], skin);
  s.box(c.clone().add(V(0.35, -0.6, 0)), [0.95, 0.75, 1.0], skin, null, 0.3);       // action-hero jaw
  s.ball(c.clone().add(V(0.98, -0.12, 0)), [0.2, 0.3, 0.17], shade);                // nose
  s.box(c.clone().add(V(0.86, -0.56, 0)), [0.1, 0.12, 0.5], 0x5a1f1a, null, 0.04);  // gritted mouth
  for (const k of [-1, 1]) {
    s.ball(c.clone().add(V(0.8, 0.12, 0.32 * k)), [0.13, 0.13, 0.19], 0xf4f1e6);
    s.ball(c.clone().add(V(0.9, 0.11, 0.29 * k)), [0.06, 0.09, 0.08], 0x15110f);
    s.box(c.clone().add(V(0.88, 0.36, 0.33 * k)), [0.2, 0.15, 0.48], o.brow ?? o.hair, [0.38 * k, 0, 0], 0.05);
    s.ball(c.clone().add(V(-0.05, -0.05, 0.8 * k)), [0.2, 0.28, 0.12], shade);
  }
  if (o.style === 'flat') { // flat-top
    s.box(c.clone().add(V(-0.12, 0.88, 0)), [1.75, 0.75, 1.55], o.hair, [0, 0, 0.06], 0.22);
    s.ball(c.clone().add(V(-0.35, 0.25, 0)), [0.8, 0.85, 0.83], o.hair);
  } else if (o.style === 'cap') { // cap worn backwards
    s.ball(c.clone().add(V(-0.1, 0.42, 0)), [1.0, 0.82, 0.9], o.hair);
    s.box(c.clone().add(V(0.1, 0.42, 0)), [1.75, 0.2, 1.62], o.trim ?? o.hair, null, 0.1);
    s.box(c.clone().add(V(-1.25, 0.3, 0)), [0.9, 0.14, 1.25], o.hair, [0, 0, 0.2], 0.07);
  } else if (o.style === 'beanie') {
    s.ball(c.clone().add(V(-0.1, 0.45, 0)), [1.0, 0.9, 0.9], o.hair);
    s.box(c.clone().add(V(-0.05, 0.36, 0)), [1.95, 0.34, 1.78], o.trim ?? o.hair, null, 0.16);
  }
  if (o.shades) s.box(c.clone().add(V(0.9, 0.13, 0)), [0.16, 0.32, 1.2], o.shades, null, 0.08);
}

// Two moulds, as in the manual: a forward with one hand high on the stick, and a defenseman hunched
// over with both hands low. Both are built with the stick on the left; buildFigures mirrors the defenseman.
function skater(k, low2) {
  const s = new Sculpt();
  const hip = V(-0.9, 4.5, 0.2), chest = V(0.35, 7.0, 0);
  // legs: front foot on the rod, back leg driving
  const kneeF = V(0.75, 2.5, -0.35), kneeB = V(-1.55, 2.3, 1.05);
  s.limb(V(-0.55, 4.3, -0.45), kneeF, 0.98, 0.72, k.pants);
  s.limb(kneeF, V(0.05, 0.8, -0.05), 0.62, 0.45, k.sock);
  s.limb(V(-1.15, 4.3, 0.65), kneeB, 0.98, 0.72, k.pants);
  s.limb(kneeB, V(-2.75, 0.95, 1.0), 0.6, 0.42, k.sock2 ?? k.sock);
  s.ball(kneeF.clone().add(V(0.38, 0, 0)), [0.5, 0.68, 0.66], k.knee);
  s.ball(kneeB.clone().add(V(0.36, 0.05, 0)), [0.5, 0.66, 0.64], k.knee);
  if (k.stripe) for (const [a, dz] of [[V(-0.1, 3.4, -1.25), 0], [V(-1.3, 3.3, 1.75), 0]]) for (let i = 0; i < 2; i++) s.box(a.clone().add(V(0, i * 0.5, dz)), [0.9, 0.2, 0.25], k.stripe, [0, 0, 0.3], 0.05);
  s.box(V(0.35, 0.45, -0.05), [1.95, 0.8, 0.95], k.shoe, null, 0.3);
  s.box(V(0.35, 0.12, -0.05), [2.05, 0.22, 1.02], k.sole ?? 0x1c1c1e, null, 0.08);
  s.box(V(-2.75, 0.62, 1.0), [1.7, 0.8, 0.9], k.shoe, [0, 0, -0.5], 0.28);
  // trunk, leaning in
  s.ball(hip, [1.15, 1.05, 1.35], k.pants);
  s.limb(hip.clone().add(V(0.05, 0.5, 0)), chest.clone().add(V(-0.1, -0.6, 0)), 1.12, 1.3, k.vest);
  s.ball(chest.clone().add(V(0, 0.15, 0)), [1.35, 1.45, 1.85], k.vest, [0, 0, -0.35]);
  s.ball(chest.clone().add(V(0.55, 0.35, 0.68)), [0.8, 0.72, 0.8], k.vest);
  s.ball(chest.clone().add(V(0.55, 0.35, -0.68)), [0.8, 0.72, 0.8], k.vest);
  s.limb(V(-0.05, 8.15, -0.65), V(-0.05, 8.15, 0.65), 0.62, 0.62, k.collar ?? k.vest);
  s.ball(V(1.3, 6.95, 0), [0.32, 0.42, 0.62], k.crest, [0, 0, -0.35]); // chest logo
  s.add(new THREE.CylinderGeometry(1.24, 1.22, 0.36, 22), k.belt ?? 0x1b1b1d, new THREE.Matrix4().compose(hip.clone().add(V(0.1, 0.74, 0)), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -0.2)), V(1, 1, 1.12)));
  // stick first, hands follow it
  const heel = V(STICK[1][0], 0.55, STICK[1][1]), toe = V(STICK[2][0], 0.55, STICK[2][1]);
  const butt = low2 ? V(1.5, 5.15, 0.35) : V(-0.35, 6.35, 2.05);
  const on = t => butt.clone().lerp(heel, t);
  const mid = on(0.62);
  s.bar(butt, mid, 0.5, 0.3, k.stick); s.bar(mid, heel, 0.5, 0.32, k.stickLow ?? k.stick);
  s.bar(on(0.93), toe, 1.05, 0.34, k.blade, 0.12);
  s.bar(heel.clone().lerp(toe, 0.8), toe.clone().lerp(heel, -0.1), 1.08, 0.38, k.tip ?? k.blade, 0.12);
  const top = on(low2 ? 0.08 : 0.14), low = on(low2 ? 0.34 : 0.45);
  const shR = V(0.15, 7.75, 1.85), shL = V(0.45, 7.7, -1.85);
  const elR = low2 ? V(0.9, 5.75, 2.35) : V(0.15, 5.7, 2.65), elL = V(1.45, 5.6, -2.35);
  for (const [sh, el, ha] of [[shR, elR, top], [shL, elL, low]]) {
    s.ball(sh, [0.95, 0.9, 0.9], k.sleeve);
    s.limb(sh, el, 0.86, 0.62, k.sleeve);
    s.limb(el, el.clone().lerp(ha, 0.55), 0.62, 0.5, k.arm);
    if (k.elbow) s.ball(el, 0.7, k.elbow);
    s.limb(el.clone().lerp(ha, 0.5), ha.clone().lerp(el, 0.12), 0.7, 0.62, k.glove);
    s.ball(ha, [0.76, 0.68, 0.72], k.glove);
  }
  head(s, V(1.05, 9.75, 0), k);
  return s;
}

function goalie(k) {
  const s = new Sculpt();
  for (const z of [-1, 1]) {
    const knee = V(0.9, 2.6, 1.5 * z);
    s.limb(V(-0.7, 3.9, 0.75 * z), knee, 1.05, 0.9, k.pants);
    s.box(V(0.75, 1.75, 1.72 * z), [1.35, 3.3, 1.75], k.pad, [0.12 * z, 0, -0.08], 0.42); // leg pad
    s.box(V(1.3, 3.15, 1.6 * z), [1.0, 1.25, 1.85], k.pad, [0.12 * z, 0, 0.35], 0.4);
    for (let i = 0; i < 3; i++) s.box(V(1.44, 0.95 + i * 0.72, 1.74 * z), [0.14, 0.14, 1.5], k.padLine, [0.12 * z, 0, 0], 0.05);
    s.box(V(0.95, 0.38, 1.85 * z), [2.1, 0.72, 1.35], k.pad, [0, -0.25 * z, 0], 0.3);
  }
  const chest = V(0.35, 6.2, 0);
  s.ball(V(-0.7, 4.3, 0), [1.4, 1.15, 1.7], k.pants);
  s.limb(V(-0.5, 4.6, 0), chest, 1.45, 1.6, k.vest);
  s.ball(chest, [1.55, 1.6, 2.2], k.vest, [0, 0, -0.4]);
  s.ball(V(1.5, 6.1, 0), [0.4, 0.55, 0.85], k.crest, [0, 0, -0.4]);
  const heel = V(GOALIE_STICK[1][0], 0.6, GOALIE_STICK[1][1]), toe = V(GOALIE_STICK[0][0], 0.6, GOALIE_STICK[0][1]);
  const hand = V(1.35, 4.0, -3.7), glove = V(1.6, 4.4, 3.35);
  s.bar(heel, toe, 1.15, 0.4, k.stick, 0.14);
  s.bar(heel.clone().add(V(0, 0.1, 0.1)), V(1.45, 3.0, -4.0), 0.95, 0.38, k.stick, 0.14);
  s.bar(V(1.5, 2.8, -4.0), V(0.4, 7.4, -3.6), 0.42, 0.3, k.stick);
  for (const [z, ha] of [[-1, hand], [1, glove]]) {
    const sh = V(0.2, 7.05, 2.15 * z), el = V(0.35, 5.0, 3.35 * z);
    s.ball(sh, [1.2, 1.05, 1.1], k.shoulder);
    s.limb(sh, el, 0.95, 0.75, k.sleeve);
    s.limb(el, ha, 0.75, 0.65, k.sleeve);
  }
  s.box(hand.clone().add(V(0.35, -0.1, 0)), [0.7, 2.5, 1.75], k.pad, [0, 0, 0.12], 0.25);       // blocker
  s.ball(glove.clone().add(V(0.25, 0.1, 0.1)), [0.85, 1.35, 1.25], k.pad, [0.2, 0, 0.2]);        // catcher
  s.ball(glove.clone().add(V(0.75, 0.1, -0.1)), [0.45, 0.85, 0.75], k.padLine);
  // helmet with a cage
  const c = V(1.25, 8.75, 0);
  s.ball(c, [1.12, 1.15, 1.0], k.helmet);
  s.ball(c, [1.16, 1.2, 0.36], k.helmet2);
  s.ball(c.clone().add(V(0.32, -0.3, 0)), [0.98, 0.92, 0.88], k.cage);
  for (const k2 of [-1, 1]) s.ball(c.clone().add(V(1.08, 0.02, 0.33 * k2)), [0.24, 0.17, 0.24], 0x101012);
  for (let i = 0; i < 3; i++) s.box(c.clone().add(V(1.16 - i * 0.05, -0.38 - i * 0.24, 0)), [0.2, 0.08, 0.95 - i * 0.15], 0x26262a, null, 0.03);
  return s;
}

const SKIN = 0xd99a6c, DARK = 0x7a4a2e, PALE = 0xe8b088;
const PURPLE = 0x4a2a9c, WHITE = 0xeae6da, TEAL = 0x0b7f82, BLACK = 0x1f1f23, YEL = 0xf0c62a, MAG = 0xd6338f, ORANGE = 0xf0621f, PADS = 0xb5651d;

// Paint jobs copied from the photo. Order = rod order: left wing, defenseman, right wing, goalie.
export const LOOKS = [
  [ // Crows: white and purple, left goal
    { style: 'beanie', hair: 0x5c2536, trim: 0x47192a, brow: 0x2a1512, skin: PALE, shades: 0xc9a93a, vest: WHITE, crest: PURPLE, sleeve: WHITE, arm: PALE, glove: 0x24362f, pants: PURPLE, knee: MAG, sock: 0x26352f, shoe: BLACK, stick: YEL, blade: BLACK, tip: YEL },
    { style: 'cap', hair: PURPLE, trim: 0x7b1c33, brow: 0x3a2416, skin: SKIN, vest: WHITE, crest: PURPLE, sleeve: WHITE, arm: PURPLE, elbow: PURPLE, glove: 0x1a86d8, pants: BLACK, stripe: WHITE, knee: BLACK, sock: BLACK, shoe: BLACK, stick: 0x7d8286, stickLow: 0x7d8286, blade: MAG },
    { style: 'flat', hair: 0x17120f, skin: DARK, vest: WHITE, crest: PURPLE, sleeve: PURPLE, arm: DARK, glove: 0xf2efe4, pants: BLACK, knee: PURPLE, sock: 0x6b2a74, sock2: BLACK, shoe: 0x7e2f7d, stick: YEL, blade: BLACK, tip: YEL },
    { helmet: 0x2a86c8, helmet2: 0xe25a5a, cage: 0xe6e2d6, vest: WHITE, crest: PURPLE, shoulder: PURPLE, sleeve: PURPLE, pants: WHITE, pad: PADS, padLine: 0x8c4a10, stick: 0xe9b21c },
  ],
  [ // Yard Dogs: teal and black, right goal
    { style: 'flat', hair: 0x17130f, skin: SKIN, vest: TEAL, crest: BLACK, sleeve: BLACK, arm: BLACK, elbow: ORANGE, glove: 0x202024, pants: 0x3a1c22, knee: ORANGE, sock: BLACK, shoe: BLACK, stick: 0x2a2a2e, blade: 0x18181b },
    { style: 'cap', hair: 0x1a1817, trim: 0x5a2a1c, brow: 0x3a1f12, skin: SKIN, vest: TEAL, crest: BLACK, sleeve: WHITE, arm: SKIN, glove: 0x12a08f, pants: 0x0f5f66, knee: TEAL, sock: TEAL, shoe: 0x12a08f, stick: 0xd6e23a, blade: 0x2b2d30 },
    { style: 'flat', hair: 0xf0cf4e, brow: 0x9a6f1e, skin: PALE, vest: TEAL, crest: BLACK, sleeve: 0xd8352a, arm: 0xd8352a, glove: 0x23282a, pants: WHITE, knee: BLACK, sock: 0x2a3432, shoe: BLACK, stick: YEL, blade: BLACK, tip: YEL },
    { helmet: 0xf2c324, helmet2: 0xd92f22, cage: 0xb9bcc0, vest: BLACK, crest: TEAL, shoulder: 0x12a0a0, sleeve: BLACK, pants: BLACK, pad: 0x26262b, padLine: 0x45454d, stick: 0x222226 },
  ],
];

export function buildFigures() {
  const mat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.35 });
  return LOOKS.map(team => team.map((k, i) => {
    const g = new THREE.Group();
    const m = (i === 3 ? goalie(k) : skater(k, i === 1)).mesh(mat);
    if (RODS[i].stick > 0) m.scale.z = -1; // stick on the right
    g.add(m);
    return g;
  }));
}
