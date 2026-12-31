// Small modelling kit: molded solids from flat outlines, with exact rounded edges and smooth normals.
// Outlines are lists of [x, v] seen from above, counter-clockwise for material, clockwise for holes (v = -z).
import * as THREE from './vendor/three.module.js';

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------- outlines ----------
export function roundRect(w, d, r, seg = 10, cx = 0, cv = 0) {
  const p = [], q = [[w / 2 - r, d / 2 - r, 0], [-w / 2 + r, d / 2 - r, 1], [-w / 2 + r, -d / 2 + r, 2], [w / 2 - r, -d / 2 + r, 3]];
  for (const [x, v, k] of q) for (let i = 0; i <= seg; i++) { const a = (k + i / seg) * Math.PI / 2; p.push([cx + x + r * Math.cos(a), cv + v + r * Math.sin(a)]); }
  return p;
}
export function circle(r, seg = 40, cx = 0, cv = 0) { const p = []; for (let i = 0; i < seg; i++) { const a = i / seg * TAU; p.push([cx + r * Math.cos(a), cv + r * Math.sin(a)]); } return p; }
// The face of a US outlet: a circle with its top and bottom sliced flat, corners just broken.
export function outletFace(r, h, cx = 0, cv = 0, seg = 22) {
  const a0 = Math.asin(h / r), p = [];
  for (const turn of [0, Math.PI]) for (let i = 0; i <= seg; i++) { const a = turn - a0 + 2 * a0 * i / seg; p.push([cx + r * Math.cos(a), cv + r * Math.sin(a)]); }
  return p;
}
// Ground hole: flat on top, round below.
export function groundHole(w, h, cx = 0, cv = 0, seg = 18) {
  const r = w / 2, p = [[cx + r, cv + h - r - 0.04], [cx + r - 0.04, cv + h - r], [cx - r + 0.04, cv + h - r], [cx - r, cv + h - r - 0.04]];
  for (let i = 0; i <= seg; i++) { const a = Math.PI + Math.PI * i / seg; p.push([cx + r * Math.cos(a), cv + r * Math.sin(a)]); }
  return p;
}
export const flip = (c) => c.slice().reverse();
export const area = (c) => { let s = 0; for (let i = 0; i < c.length; i++) { const a = c[i], b = c[(i + 1) % c.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };

function prep(c) {
  const p = []; for (const a of c) { const b = p[p.length - 1]; if (!b || Math.hypot(a[0] - b[0], a[1] - b[1]) > 1e-4) p.push(a); }
  if (Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 1e-4) p.pop();
  const n = p.length, e = p.map((a, i) => { const b = p[(i + 1) % n], dx = b[0] - a[0], dv = b[1] - a[1], l = Math.hypot(dx, dv); return [dv / l, -dx / l]; });
  const m = p.map((_, i) => { const a = e[(i + n - 1) % n], b = e[i], k = 1 + a[0] * b[0] + a[1] * b[1]; return k < 0.25 ? [(a[0] + b[0]) * 2, (a[1] + b[1]) * 2] : [(a[0] + b[0]) / k, (a[1] + b[1]) / k]; });
  const s = m.map((a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l]; });
  const soft = p.map((_, i) => { const a = e[(i + n - 1) % n], b = e[i]; return a[0] * b[0] + a[1] * b[1] > 0.8; });
  return { p, e, m, s, soft, n };
}

// ---------- profiles: how an edge runs from bottom to top. Rows are [outward offset, height, normal out, normal up] ----------
export const arc = (o, y, r, a0, a1, n = 6, sign = 1) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [o + r * Math.cos(a), y + r * Math.sin(a), sign * Math.cos(a), sign * Math.sin(a)]; });
export const wall = (y0, y1, top = 0.2, bottom = 0, n = 6) => [[...(bottom ? arc(-bottom, y0 + bottom, bottom, -Math.PI / 2, 0, n) : [[0, y0, 1, 0]]), ...(top ? arc(-top, y1 - top, top, 0, Math.PI / 2, n) : [[0, y1, 1, 0]])]];

export class Solid {
  constructor() { this.pos = []; this.nor = []; this.uv = []; }
  tri(a, b, c, na, nb, nc, ua = [0, 0], ub = [0, 0], uc = [0, 0]) { this.pos.push(...a, ...b, ...c); this.nor.push(...na, ...nb, ...nc); this.uv.push(...ua, ...ub, ...uc); }
  sweep(contour, profile) {
    const c = prep(contour);
    for (let i = 0; i < c.n; i++) {
      const j = (i + 1) % c.n, e = c.e[i], na = c.soft[i] ? c.s[i] : e, nb = c.soft[j] ? c.s[j] : e;
      const at = (k, o, y) => [c.p[k][0] + c.m[k][0] * o, y, -(c.p[k][1] + c.m[k][1] * o)], nn = (n, r) => [n[0] * r[2], r[3], -n[1] * r[2]];
      for (const seg of profile) for (let s = 0; s + 1 < seg.length; s++) {
        const r0 = seg[s], r1 = seg[s + 1], a0 = at(i, r0[0], r0[1]), b0 = at(j, r0[0], r0[1]), a1 = at(i, r1[0], r1[1]), b1 = at(j, r1[0], r1[1]);
        this.tri(a0, b0, b1, nn(na, r0), nn(nb, r0), nn(nb, r1)); this.tri(a0, b1, a1, nn(na, r0), nn(nb, r1), nn(na, r1));
      }
    }
    return this;
  }
  cap(outer, y, { holes = [], out = 0, holeOut = null, down = false } = {}) {
    const grow = (c, o) => { const k = prep(c); return k.p.map((p, i) => new THREE.Vector2(p[0] + k.m[i][0] * o, p[1] + k.m[i][1] * o)); };
    const O = grow(outer, out), H = holes.map((h, i) => grow(h, holeOut ? holeOut[i] : 0)), all = [O, ...H].flat();
    for (const t of THREE.ShapeUtils.triangulateShape(O, H)) {
      let [a, b, c] = t.map((i) => all[i]); const s = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
      if ((s < 0) !== down) [b, c] = [c, b];
      const n = [0, down ? -1 : 1, 0]; this.tri(...[a, b, c].map((q) => [q.x, y, -q.y]), n, n, n);
    }
    return this;
  }
  // a whole molded block: walls, top face, rounded edges
  block(contour, y0, y1, r = 0.2, { holes = [], bottom = 0, floor = false } = {}) {
    this.sweep(contour, wall(y0, y1, r, bottom)); this.cap(contour, y1, { holes: holes.map((h) => h.c), out: -r, holeOut: holes.map((h) => -(h.r ?? 0.1)) });
    for (const h of holes) this.sweep(h.c, wall(h.y ?? y0, y1, h.r ?? 0.1));
    if (floor) this.cap(contour, y0, { out: -bottom, down: true });
    return this;
  }
  // a surface f(u, v) -> [x, y, z], closed around u
  skin(nu, nv, f) {
    const P = []; for (let j = 0; j <= nv; j++) { const row = []; for (let i = 0; i < nu; i++) row.push(f(i / nu, j / nv)); P.push(row); }
    const N = P.map((row, j) => row.map((_, i) => { const a = P[j][(i + 1) % nu], b = P[j][(i + nu - 1) % nu], c = P[Math.min(nv, j + 1)][i], d = P[Math.max(0, j - 1)][i]; const u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], v = [c[0] - d[0], c[1] - d[1], c[2] - d[2]]; const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1; return n.map((k) => k / l); }));
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const k = (i + 1) % nu; this.tri(P[j][i], P[j][k], P[j + 1][k], N[j][i], N[j][k], N[j + 1][k]); this.tri(P[j][i], P[j + 1][k], P[j + 1][i], N[j][i], N[j + 1][k], N[j + 1][i]); }
    return this;
  }
  bend(f) { for (let i = 0; i < this.pos.length; i += 3) { const [p, n] = f(this.pos.slice(i, i + 3), this.nor.slice(i, i + 3)); const l = Math.hypot(...n) || 1; for (let k = 0; k < 3; k++) { this.pos[i + k] = p[k]; this.nor[i + k] = n[k] / l; } } return this; }
  geometry() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); return g;
  }
}

// ---------- words ----------
const inside = (p, c) => { let r = false; for (let i = 0, j = c.length - 1; i < c.length; j = i++) if ((c[i][1] > p[1]) !== (c[j][1] > p[1]) && p[0] < (c[j][0] - c[i][0]) * (p[1] - c[i][1]) / (c[j][1] - c[i][1]) + c[i][0]) r = !r; return r; };
// raised shapes from closed outlines (counter-clockwise or not, holes found by nesting), lying flat, baseline at v = 0
export function raise(cs, height, bevel) {
  const b = new Solid(), solid = [], hole = []; for (const c of cs) (cs.filter((o) => o !== c && inside(c[0], o)).length % 2 ? hole : solid).push(c);
  for (const c of solid) {
    const o = area(c) > 0 ? c : flip(c), hs = hole.filter((h) => inside(h[0], c)).map((h) => (area(h) < 0 ? h : flip(h)));
    b.block(o, 0, height, bevel, { holes: hs.map((h) => ({ c: h, r: bevel })) });
  }
  return b.geometry();
}
// Any words in any loaded typeface, traced off a hidden canvas into outlines. Sizes come back in cap heights.
export function traceWords(text, font, size = 260) {
  const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }), set = () => { x.font = font(size); x.textBaseline = 'alphabetic'; }; set();
  const m = x.measureText(text), pad = 12, up = Math.ceil(Math.max(m.actualBoundingBoxAscent, size)) + pad, dn = Math.ceil(m.actualBoundingBoxDescent) + pad, lf = Math.ceil(m.actualBoundingBoxLeft) + pad; c.width = Math.ceil(m.actualBoundingBoxRight) + lf + pad; c.height = up + dn; set(); x.fillText(text, lf, up);
  const W = c.width, H = c.height, a = x.getImageData(0, 0, W, H).data, at = (i, j) => a[(j * W + i) * 4 + 3] - 127.5, next = new Map(), pt = new Map(), key = (i, j, v) => (j * W + i) * 2 + v;
  // one step per cell: walk the edge with the ink on the left
  const cross = (i, j, v) => { const k = key(i, j, v); if (!pt.has(k)) { const p = at(i, j), q = v ? at(i, j + 1) : at(i + 1, j), t = p / (p - q); pt.set(k, v ? [i, j + t] : [i + t, j]); } return k; };
  for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
    const n = (at(i, j) > 0) | (at(i + 1, j) > 0) << 1 | (at(i + 1, j + 1) > 0) << 2 | (at(i, j + 1) > 0) << 3; if (n === 0 || n === 15) continue;
    const T = () => cross(i, j, 0), B = () => cross(i, j + 1, 0), L = () => cross(i, j, 1), R = () => cross(i + 1, j, 1), go = (p, q) => next.set(p, q);
    if (n === 1) go(L(), T()); else if (n === 2) go(T(), R()); else if (n === 3) go(L(), R()); else if (n === 4) go(R(), B()); else if (n === 5) { go(L(), T()); go(R(), B()); } else if (n === 6) go(T(), B()); else if (n === 7) go(L(), B()); else if (n === 8) go(B(), L()); else if (n === 9) go(B(), T()); else if (n === 10) { go(T(), R()); go(B(), L()); } else if (n === 11) go(B(), R()); else if (n === 12) go(R(), L()); else if (n === 13) go(R(), T()); else if (n === 14) go(T(), L());
  }
  const thin = (p, e) => { if (p.length < 3) return p; const [ax, ay] = p[0], [bx, by] = p[p.length - 1], l = Math.hypot(bx - ax, by - ay) || 1; let d = 0, k = 0; for (let i = 1; i < p.length - 1; i++) { const q = Math.abs((p[i][0] - ax) * (by - ay) - (p[i][1] - ay) * (bx - ax)) / l; if (q > d) { d = q; k = i; } } return d > e ? [...thin(p.slice(0, k + 1), e).slice(0, -1), ...thin(p.slice(k), e)] : [p[0], p[p.length - 1]]; };
  const out = [], cap = x.measureText('H').actualBoundingBoxAscent;
  while (next.size) { const s0 = next.keys().next().value, loop = []; let k = s0; while (next.has(k)) { loop.push(pt.get(k)); const q = next.get(k); next.delete(k); k = q; } if (loop.length < 8) continue; const h = loop.length >> 1, r = [...thin(loop.slice(0, h + 1), 0.3).slice(0, -1), ...thin([...loop.slice(h), loop[0]], 0.3).slice(0, -1)]; if (r.length > 2) out.push(r.map(([px, py]) => [(px - W / 2) / cap, (up - py) / cap])); }
  return { contours: out, width: (W - 2 * pad) / cap, top: (up - pad) / cap, low: -(dn - pad) / cap };
}

// ---------- a cable that can be moved every frame ----------
export class Cable {
  constructor(radius, segs, radial, material) {
    this.r = radius; this.s = segs; this.k = radial; const n = (segs + 1) * (radial + 1), idx = [];
    this.geo = new THREE.BufferGeometry(); this.P = new Float32Array(n * 3); this.N = new Float32Array(n * 3);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.P, 3).setUsage(THREE.DynamicDrawUsage)); this.geo.setAttribute('normal', new THREE.BufferAttribute(this.N, 3).setUsage(THREE.DynamicDrawUsage));
    for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) { const a = i * (radial + 1) + j, b = a + radial + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    this.geo.setIndex(idx); this.mesh = new THREE.Mesh(this.geo, material); this.mesh.frustumCulled = false; this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.pts = Array.from({ length: segs + 1 }, () => new THREE.Vector3()); this.tan = this.pts.map(() => new THREE.Vector3());
  }
  // beziers: list of [p0, c0, c1, p1] joined end to end
  set(beziers, shares) {
    const total = shares.reduce((a, b) => a + b, 0), { s, pts } = this; let seg = 0, start = 0, acc = shares[0] / total;
    for (let i = 0; i <= s; i++) {
      const t = i / s; while (t > acc + 1e-9 && seg < beziers.length - 1) { start = acc; seg++; acc += shares[seg] / total; }
      const u = clamp((t - start) / (acc - start), 0, 1), w = 1 - u, [a, b, c, d] = beziers[seg];
      pts[i].set(0, 0, 0).addScaledVector(a, w * w * w).addScaledVector(b, 3 * w * w * u).addScaledVector(c, 3 * w * u * u).addScaledVector(d, u * u * u);
    }
    this.skin();
  }
  through(P) {
    const { s, pts } = this, n = P.length - 1;
    for (let i = 0; i <= s; i++) { const t = i / s * n, k = Math.min(n - 1, Math.floor(t)), u = t - k, a = P[Math.max(0, k - 1)], b = P[k], c = P[k + 1], d = P[Math.min(n, k + 2)]; for (const q of ['x', 'y', 'z']) pts[i][q] = 0.5 * (2 * b[q] + (c[q] - a[q]) * u + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * u * u + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * u * u * u); }
    this.skin();
  }
  skin() {
    const { s, k, r, pts, tan } = this;
    for (let i = 0; i <= s; i++) tan[i].subVectors(pts[Math.min(s, i + 1)], pts[Math.max(0, i - 1)]).normalize();
    const n = new THREE.Vector3(), b = new THREE.Vector3(), t0 = tan[0]; n.set(Math.abs(t0.x) < 0.9 ? 1 : 0, Math.abs(t0.x) < 0.9 ? 0 : 1, 0); n.addScaledVector(t0, -n.dot(t0)).normalize();
    for (let i = 0; i <= s; i++) {
      n.addScaledVector(tan[i], -n.dot(tan[i])).normalize(); b.crossVectors(tan[i], n);
      for (let j = 0; j <= k; j++) { const a = j / k * TAU, c = Math.cos(a), d = Math.sin(a), o = (i * (k + 1) + j) * 3; for (const [ax, q] of [['x', 0], ['y', 1], ['z', 2]]) { const v = n[ax] * c + b[ax] * d; this.N[o + q] = v; this.P[o + q] = pts[i][ax] + v * r; } }
    }
    this.geo.attributes.position.needsUpdate = this.geo.attributes.normal.needsUpdate = true;
  }
}
