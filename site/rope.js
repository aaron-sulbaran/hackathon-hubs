// A cable with weight: it lies on the table, drapes over the strip, and pulls straight when the plug moves. Damped, no bounce.
import * as THREE from './vendor/three.module.js';
const TOP = 3.7, R = 0.34, G = 620, STEP = 1 / 240, S = 4; // the first few points follow the neck of the plug
export class Rope {
  constructor({ length, nodes = 52, anchor, sag = [], bend = 2.5 }) { this.n = nodes; this.seg = length / (nodes - 1); this.least = [2, 4, 7, 10, 13].map((j) => { const a = Math.min(j * this.seg / 2 / bend, Math.PI / 2); return [j, 2 * bend * Math.sin(a), j < 5 ? 0.7 : 0.45]; }); this.anchor = new THREE.Vector3(...anchor); this.sag = sag; this.p = Array.from({ length: nodes }, () => new THREE.Vector3()); this.q = this.p.map(() => new THREE.Vector3()); this.rest = 0; this.t = 0; }
  // what is drawn: the same points, ironed
  smooth() { let a = this.p; for (let k = 0; k < 3; k++) a = a.map((v, i) => (i < 2 || i > a.length - 2 ? v : v.clone().multiplyScalar(2).add(a[i - 1]).add(a[i + 1]).multiplyScalar(0.25))); return a; }
  head(s) { const m = s.plugs[0].g.matrixWorld; return [new THREE.Vector3(0, 5.1, 0).applyMatrix4(m), new THREE.Vector3(0, 1, 0).transformDirection(m)]; }
  // lay it out along a few points, then let it fall and settle before anyone looks
  lay(s, seconds = 3.2) {
    const [h, d] = this.head(s), c = new THREE.CatmullRomCurve3([h, h.clone().addScaledVector(d, 2.4), ...this.sag.map((v) => new THREE.Vector3(...v)), this.anchor], false, 'centripetal'); c.getSpacedPoints(this.n - 1).forEach((v, i) => { this.p[i].copy(v); this.q[i].copy(v); }); for (let t = 0; t < seconds; t += STEP) this.tick(h, d, s); this.rest = 1; this.q.forEach((v, i) => v.copy(this.p[i])); this.was = h.clone();
  }
  run(dt, s) {
    s.plugs[0].g.updateMatrixWorld(true); const [h, d] = this.head(s); if (this.was && h.distanceTo(this.was) > 0.002) this.rest = 0; else if (this.rest > 0.4) return false; const from = this.was || h; this.t += Math.min(dt, 0.034); const n = Math.floor(this.t / STEP); this.t -= n * STEP; let fast = 0;
    for (let k = 1; k <= n; k++) fast = Math.max(fast, this.tick(from.clone().lerp(h, k / n), d, s)); this.was = h.clone(); this.rest = fast < 0.012 ? this.rest + dt : 0; return true;
  }
  tick(h, d, s) {
    const { p, q, n, seg } = this, v = new THREE.Vector3(), c = Math.cos(s.turn), si = Math.sin(s.turn), half = s.layout.half; let fast = 0;
    for (let i = S; i < n - 1; i++) { v.subVectors(p[i], q[i]).multiplyScalar(0.982); q[i].copy(p[i]); p[i].add(v); p[i].y -= G * STEP * STEP; }
    for (let k = 0; k < 18; k++) {
      for (let i = 0; i < S; i++) { const u = seg * i; p[i].copy(h).addScaledVector(d, u); if (this.lean) p[i].addScaledVector(this.lean, u * u * 0.13); } p[n - 1].copy(this.anchor);
      for (let i = 0; i < n - 1; i++) { v.subVectors(p[i + 1], p[i]); const l = v.length() || 1e-6, e = (l - seg) / l, a = i < S ? 0 : 0.5, b = i + 1 > n - 2 || i + 1 < S ? 0 : i < S ? 1 : 0.5; p[i].addScaledVector(v, e * a); p[i + 1].addScaledVector(v, -e * b); }
      // a thick cable will not turn tighter than its bend: points further along keep at least the chord of that circle
      for (const [j, least, stiff] of this.least) for (let i = 0; i < n - j; i++) { v.subVectors(p[i + j], p[i]); const l = v.length() || 1e-6; if (l < least) { const e = (l - least) / l * stiff, a = i >= S, b = i + j >= S && i + j < n - 1; if (a) p[i].addScaledVector(v, e * (b ? 0.5 : 1)); if (b) p[i + j].addScaledVector(v, -e * (a ? 0.5 : 1)); } }
      for (let i = S; i < n - 1; i++) {
        const o = p[i]; if (o.y < R) o.y = R;
        const x = o.x * c - o.z * si, z = o.x * si + o.z * c, dx = half + R - Math.abs(x), dz = 4.2 + R - Math.abs(z), dy = TOP + R - o.y;
        if (dx > 0 && dz > 0 && dy > 0) { if (dy <= dz + 0.6 && dy <= dx + 0.6) o.y += dy; else if (dz <= dx) { const m = Math.sign(z) * dz; o.x += m * si; o.z += m * c; } else { const m = Math.sign(x) * dx; o.x += m * c; o.z -= m * si; } }
      }
    }
    for (let i = S; i < n - 1; i++) { const o = p[i]; if (o.y < R + 0.03) { q[i].x += (o.x - q[i].x) * 0.35; q[i].z += (o.z - q[i].z) * 0.35; } else if (Math.abs(o.y - TOP - R) < 0.05) { q[i].x += (o.x - q[i].x) * 0.2; q[i].z += (o.z - q[i].z) * 0.2; } fast = Math.max(fast, Math.abs(o.x - q[i].x) + Math.abs(o.z - q[i].z) + Math.max(0, Math.abs(o.y - q[i].y) - G * STEP * STEP)); }
    return fast;
  }
}
