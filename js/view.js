// Draws one snapshot of the simulation: figures on their rods, handles outside the walls, the ball.
import * as THREE from '../vendor/three.min.js';
import { S, NR, RODS, BALL_R, PHASE, FIELD, pivot } from './sim.js';
import { buildFigures } from './figures.js';
import { buildTable } from './table.js';
import { isTouch } from './input.js';

export const TEAM_COLOR = [0x14c9c0, 0x8a5cff];
const HANDLE_Z = [-20, 0, 15.5]; // where each rod comes out of the end wall

export class View {
  constructor(canvas) {
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1.0;
    const sc = this.scene = new THREE.Scene();
    sc.background = new THREE.Color(0x14141f); sc.fog = new THREE.Fog(0x14141f, 150, 330);
    const pm = new THREE.PMREMGenerator(r); sc.environment = pm.fromScene(new THREE.RoomEnvironment(), 0.04).texture; sc.environmentIntensity = 0.42;
    sc.add(new THREE.HemisphereLight(0xdfe6ff, 0x4a3a30, 0.75));
    const sun = this.sun = new THREE.DirectionalLight(0xfff0dc, 2.5); sun.position.set(-26, 78, 38); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -54, right: 54, top: 48, bottom: -48, near: 10, far: 160 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05; sun.shadow.radius = 4;
    sc.add(sun);
    this.cam = new THREE.PerspectiveCamera(36, 1, 1, 600);

    this.table = buildTable(); sc.add(this.table.root);
    this.figs = buildFigures(); this.figs.flat().forEach(f => sc.add(f));
    this.buildRods(); this.buildBall();
    this.side = 0; this.mode = 'menu'; this.shake = 0; this.t = 0; this.active = -1;
    this.camPos = new THREE.Vector3(-20, 70, 110); this.camAt = new THREE.Vector3(0, 2, 0); this.snap = true;
  }

  buildRods() {
    const chrome = new THREE.MeshStandardMaterial({ color: 0xd6d9de, metalness: 1, roughness: 0.22 });
    this.handles = [[], []];
    for (let t = 0; t < 2; t++) for (let i = 0; i < NR; i++) {
      const g = new THREE.Group(), spin = new THREE.Group(); g.add(spin);
      const grip = new THREE.MeshStandardMaterial({ color: 0x1b1b20, roughness: 0.7, emissive: TEAM_COLOR[t], emissiveIntensity: 0 });
      const cap = new THREE.MeshStandardMaterial({ color: TEAM_COLOR[t], roughness: 0.4 });
      const add = (geo, m, x) => { const o = new THREE.Mesh(geo, m); o.position.x = x; o.castShadow = true; spin.add(o); return o; };
      // handle points away from the table along local -x
      const rod = add(new THREE.CylinderGeometry(0.42, 0.42, 26, 14), chrome, 13); rod.rotation.z = Math.PI / 2;
      const h = add(new THREE.CylinderGeometry(1.35, 1.2, 6.4, 20), grip, -3); h.rotation.z = Math.PI / 2;
      for (let k = 0; k < 5; k++) { const c = add(new THREE.TorusGeometry(1.32, 0.13, 6, 20), grip, -0.8 - k * 1.1); c.rotation.y = Math.PI / 2; }
      const e = add(new THREE.CylinderGeometry(1.42, 1.42, 0.7, 20), cap, -6.4); e.rotation.z = Math.PI / 2;
      const fin = add(new THREE.RoundedBoxGeometry(4.6, 0.9, 0.6, 2, 0.2), cap, -3.2); fin.position.y = 1.5; // shows the twist
      this.scene.add(g); this.handles[t].push({ g, spin, grip });
    }
    // 1 2 3 on the wall, above the rod each key grabs
    this.tags = isTouch ? [] : [0, 1, 2].map(rod => {
      const mats = [['#e9e5d8', '#1a1a22'], ['#f6cf2a', '#1a1608']].map(([bg, ink]) => {
        const c = document.createElement('canvas'); c.width = c.height = 96; const g = c.getContext('2d');
        g.fillStyle = bg; g.beginPath(); g.roundRect(6, 6, 84, 84, 20); g.fill(); g.fillStyle = ink; g.font = '700 60px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(rod + 1, 48, 51);
        const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; return new THREE.SpriteMaterial({ map, depthTest: false, toneMapped: false, fog: false });
      });
      const s = new THREE.Sprite(mats[0]); s.scale.setScalar(3); s.renderOrder = 11; this.scene.add(s); return { s, rod, mats };
    });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(1.75, 2.25, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.06; this.scene.add(this.ring);
  }

  buildBall() {
    const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#e9ecf0'; g.fillRect(0, 0, 256, 128);
    for (let i = 0; i < 70; i++) { g.strokeStyle = `rgba(60,64,72,${0.15 + Math.random() * 0.3})`; g.lineWidth = 0.6 + Math.random() * 1.6; g.beginPath(); const x = Math.random() * 256, y = Math.random() * 128; g.moveTo(x, y); g.lineTo(x + Math.random() * 34 - 17, y + Math.random() * 20 - 10); g.stroke(); }
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R * 1.18, 32, 24), new THREE.MeshStandardMaterial({ map, metalness: 0.85, roughness: 0.14, envMapIntensity: 3.4, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.16 }));
    this.ball.castShadow = true; this.scene.add(this.ball);
    // Easier to follow than real steel: a soft pool of light under it, and a ghost that shows through whatever hides it.
    const [hc, hg] = [document.createElement('canvas')].map(k => { k.width = k.height = 128; return [k, k.getContext('2d')]; })[0], rg = hg.createRadialGradient(64, 64, 8, 64, 64, 64);
    rg.addColorStop(0, 'rgba(255,255,255,.75)'); rg.addColorStop(0.45, 'rgba(255,250,225,.22)'); rg.addColorStop(1, 'rgba(255,250,225,0)'); hg.fillStyle = rg; hg.fillRect(0, 0, 128, 128);
    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 6.4), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(hc), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55 }));
    this.halo.rotation.x = -Math.PI / 2; this.scene.add(this.halo);
    this.ghost = new THREE.Mesh(this.ball.geometry, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.42, depthTest: false, depthWrite: false })); this.ghost.renderOrder = 10; this.scene.add(this.ghost);
    const N = this.trailN = 14; this.trail = [];
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 6), 3)); geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 8), 4));
    const idx = []; for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } geo.setIndex(idx);
    this.streak = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide })); this.streak.frustumCulled = false; this.scene.add(this.streak);
  }

  resize() {
    const w = innerWidth, h = innerHeight; this.r.setPixelRatio(Math.min(devicePixelRatio, w < 900 ? 1.75 : 2)); this.r.setSize(w, h, false);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.snap = true; this.short = h < 480 && w > h * 1.6; // a phone held sideways
  }

  cameraGoal() { // -> [position, look-at, vertical field of view]
    const s = this.side ? -1 : 1, a = this.cam.aspect, p = new THREE.Vector3(), at = new THREE.Vector3();
    const fit = (base, halfWidthDeg) => Math.max(base, 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(halfWidthDeg * Math.PI / 180) / a))); // widen on narrow screens
    if (this.mode === 'menu') {
      const w = Math.sin(this.t * 0.16) * 0.42 + 0.06, tall = a < 1, d = tall ? 190 : 122, off = tall ? 0 : -13; // slide right, clear of the menu
      p.set(Math.sin(w) * d + Math.cos(w) * off, tall ? 105 : 66, Math.cos(w) * d - Math.sin(w) * off); at.set(Math.cos(w) * off, tall ? 14 : 5, -Math.sin(w) * off); return [p, at, 36];
    }
    if (this.mode === 'side' && this.short) { p.set(0, 66, 88); at.set(0, 0, 0.5); return [p, at, fit(25.5, 23.5)]; } // just the street; the building runs off the top
    if (this.mode === 'side') { p.set(0, 82, 88); at.set(0, 2, -1.5); return [p, at, fit(34, a < 1 ? 22 : 27.5)]; }
    // Behind your own goal, looking down the alley: far net at the top, your handles at the bottom.
    p.set(-95 * s, 98, 0); at.set(-13.2 * s, 0, 0); return [p, at, fit(36.2, 14.4)];
  }

  // st: Float64Array like the sim state (already interpolated); info: { active, dt }
  render(st, info) {
    const dt = info.dt; this.t += dt;
    const o = { x: 0, z: 0, a: 0 };
    for (let t = 0; t < 2; t++) for (let i = 0; i < NR; i++) {
      pivot(st, t, i, o);
      const f = this.figs[t][i]; f.position.set(o.x, 0, o.z); f.rotation.y = -o.a;
      const p = st[S.ROD + (t * NR + i) * 4], ang = st[S.ROD + (t * NR + i) * 4 + 2], sg = t ? -1 : 1, H = this.handles[t][i], rod = RODS[i];
      const out = (rod.max - p) * 0.5; // pushed all the way in = handle at the wall
      if (rod.goalie) { // goalie rods come out of the long sides
        H.g.position.set(sg * rod.x, -3.6, sg * (30.5 + (p - rod.min))); H.g.rotation.y = sg > 0 ? Math.PI / 2 : -Math.PI / 2;
      } else { H.g.position.set(-sg * (42.9 + out), -1.6, sg * HANDLE_Z[i]); H.g.rotation.y = sg > 0 ? 0 : Math.PI; }
      H.spin.rotation.x = ang;
      const on = info.active === i && t === this.side && this.mode !== 'menu';
      H.grip.emissiveIntensity += ((on ? 0.9 : 0) - H.grip.emissiveIntensity) * Math.min(1, dt * 14);
      if (on) { this.ring.position.x = o.x; this.ring.position.z = o.z; }
    }
    for (const { s, rod, mats } of this.tags) { const g = this.side ? -1 : 1; s.visible = info.active >= 0 && this.mode !== 'menu'; s.position.set(-g * 43.2, 1.6, g * HANDLE_Z[rod]); s.material = mats[+(rod === info.active)]; }
    this.ring.visible = info.active >= 0 && this.mode !== 'menu';
    this.ring.material.color.setHex(TEAM_COLOR[this.side]).lerp(new THREE.Color(0xffffff), 0.35);

    this.table.nets.forEach((m, t) => { const own = this.mode === 'end' && t === this.side; m.opacity = own ? 0.3 : 1; m.alphaTest = own ? 0.02 : 0.35; });

    const ph = st[S.PHASE], show = ph >= PHASE.PLAY && st[S.BZ] > -40;
    this.ball.visible = this.halo.visible = this.ghost.visible = show;
    const bx = st[S.BX], bz = st[S.BZ], by = BALL_R * 1.18 + this.table.bankHeight(bx, bz);
    if (show) {
      const px = this.ball.position.x, pz = this.ball.position.z, dx = bx - px, dz = bz - pz, l = Math.hypot(dx, dz);
      if (l > 1e-4 && l < 12) this.ball.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(dz / l, 0, -dx / l), l / BALL_R));
      this.ball.position.set(bx, by, bz); this.ghost.position.copy(this.ball.position); this.halo.position.set(bx, by - BALL_R + 0.05, bz);
      if (l > 12) this.trail.length = 0;
      this.trail.unshift([bx, by, bz]); if (this.trail.length > this.trailN) this.trail.length = this.trailN;
    } else this.trail.length = 0;
    this.drawStreak(show ? Math.hypot(st[S.BVX], st[S.BVZ]) : 0);

    const [p, at, fov] = this.cameraGoal(), k = this.snap || this.mode === 'menu' && this.t < 0.2 ? 1 : 1 - Math.exp(-dt * 4.5);
    this.snap = false; this.camPos.lerp(p, k); this.camAt.lerp(at, k);
    if (Math.abs(this.cam.fov - fov) > 0.01) { this.cam.fov = fov; this.cam.updateProjectionMatrix(); }
    this.cam.position.copy(this.camPos);
    if (this.shake > 0.01) { this.cam.position.x += (Math.random() - 0.5) * this.shake; this.cam.position.y += (Math.random() - 0.5) * this.shake; this.shake *= Math.exp(-dt * 9); }
    this.cam.lookAt(this.camAt);
    this.r.render(this.scene, this.cam);
  }

  drawStreak(speed) {
    const g = this.streak.geometry, P = g.attributes.position.array, C = g.attributes.color.array, T = this.trail, n = T.length;
    this.streak.visible = n > 2 && speed > 60; if (!this.streak.visible) return;
    const strength = Math.min(1, (speed - 60) / 170);
    for (let i = 0; i < this.trailN; i++) {
      const a = T[Math.min(i, n - 1)], b = T[Math.min(i + 1, n - 1)], q = i + 1 < n ? [a, b] : [T[n - 2], T[n - 1]];
      let dx = q[0][0] - q[1][0], dz = q[0][2] - q[1][2]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const w = BALL_R * 0.85 * (1 - i / this.trailN), al = strength * 0.5 * (1 - i / this.trailN) ** 1.5 * (i < n ? 1 : 0);
      P.set([a[0] - dz * w, 0.5 + a[1] - BALL_R, a[2] + dx * w, a[0] + dz * w, 0.5 + a[1] - BALL_R, a[2] - dx * w], i * 6); C.set([1, 1, 1, al, 1, 1, 1, al], i * 8);
    }
    g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = true;
  }
}
