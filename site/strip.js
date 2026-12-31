// The power strip: one studio scene, modelled here in code. Units are centimetres.
// Its shape never changes. How it looks comes from a casing (see looks/GUIDE.md): colors, a flat wrap, a typeface.
import * as THREE from './vendor/three.module.js';
import { bestOn } from './looks/rules.js';
import { Solid, Cable, roundRect, circle, outletFace, groundHole, flip, wall, arc, raise, traceWords, clamp, smooth, TAU } from './solid.js';

import { CABLES } from './cables.js'; export { CABLES };
const SOCKET_V = 1.05, SWITCH_V = -2.35, TOP = 3.7, NEEDS = '#FF6A00';
// where the outlets sit along the strip: four, evenly, unless a page asks for something else
export const STANDARD = { xs: [-9.3, -3.1, 3.1, 9.3], half: 13.9 };
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const mat = (o) => new THREE.MeshStandardMaterial(o), phys = (o) => new THREE.MeshPhysicalMaterial(o);

// ---------- parts ----------
const mesh = (solid, material, cast = true) => { const m = new THREE.Mesh(solid.geometry ? solid.geometry() : solid, material); m.castShadow = cast; m.receiveShadow = true; return m; };

function outletHoles(cx, v) { return [roundRect(0.26, 1.02, 0.03, 2, cx - 0.76, v + 0.5), roundRect(0.23, 0.82, 0.03, 2, cx + 0.76, v + 0.5), groundHole(0.62, 0.66, cx, v - 0.75)]; }

const openings = (xs) => xs.flatMap((x) => [{ c: flip(outletFace(2.02, 1.7, x, SOCKET_V)), r: 0.13, y: 1.4 }, { c: flip(roundRect(2.62, 1.66, 0.22, 6, x, SWITCH_V)), r: 0.13, y: 1.4 }]);

// ---------- the casing: one body, and a label wrapped around it ----------
// The wrap is a flat drawing 24 x 14: back edge (2.8), top (8.4), front edge (2.8). At 100 px to the unit that is 2400 x 1400.
export const WRAP = { w: 24, h: 14, edge: 2.8 };
function shell({ xs, half }) {
  const out = roundRect(half * 2, 8.4, 0.95, 10), holes = openings(xs), sx = half - 0.95, screws = [-sx, sx].map((x) => ({ c: flip(circle(0.46, 36, x, 0)), r: 0.08, y: TOP - 0.35 })), all = [...holes, ...screws], y0 = 0.92, r = 0.3;
  const skin = new Solid(), rest = new Solid(); skin.sweep(out, wall(y0, TOP, r, 0.07)); skin.cap(out, TOP, { holes: all.map((h) => h.c), out: -r, holeOut: all.map((h) => -h.r) });
  for (const h of all) rest.sweep(h.c, wall(h.y, TOP, h.r)); rest.cap(out, y0, { out: -0.07, down: true });
  const g = skin.geometry(), p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv, full = 2 * (half - 1.3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), ny = n.getY(i), nz = n.getZ(i), end = Math.abs(n.getX(i)) > 0.5 && ny < 0.9; let w;
    if (y > TOP - 1e-4) w = 7 + z; else { const s = z > 0 ? 1 : -1, a = Math.atan2(Math.max(0, ny), Math.abs(nz)) / (Math.PI / 2), k = y > TOP - r - 1e-4 ? 4.5 - 0.6 * a : 4.2 + (TOP - y); w = 7 + s * k; }
    uv.setXY(i, end ? (x > 0 ? 1 : 0) : 0.5 + x / full, 1 - clamp(w / 14, 0, 1));
  }
  return { skin: g, rest: rest.geometry(), full };
}
// the drawing on its body color, as wide as this strip is long (it mirrors itself if the strip is longer than the drawing)
function wrapTexture(casing, full, flatEdge) {
  const k = Math.min(casing.wrap ? 96 : 8, 4000 / full), label = full - 1.2;
  return canvasTexture(Math.round(full * k), Math.round(14 * k), (c, w, h) => {
    c.fillStyle = casing.colors.body; c.fillRect(0, 0, w, h); if (!casing.wrap) return; const W = WRAP.w * k, l = 0.6 * k; c.save(); c.beginPath(); c.rect(l, 0, label * k, h); c.clip();
    for (let i = -2; i <= 2; i++) { c.save(); c.translate(w / 2 + i * W, 0); if (i % 2) c.scale(-1, 1); c.drawImage(casing.wrap, -W / 2, 0, W, h); c.restore(); }
    // where a name stands under every outlet, the front edge is the one flat color from its middle, whatever is drawn at its ends
    if (flatEdge) { const [r, g, b] = c.getImageData(w / 2, h * 0.9, 1, 1).data; c.fillStyle = `rgb(${r},${g},${b})`; c.fillRect(0, h * 0.8, w, h * 0.2); } c.restore();
  });
}
// a name stands raised on the front edge, in whichever casing color reads best on what is drawn behind it
function nameOn(casing, tex, full, text, at, room, cap) {
  const t = traceWords(text, casing.font), k = Math.min(cap, room / t.width, 1.5 / Math.max(1, t.top) , 2.0 / (t.top - t.low)), c = tex.image, u = (x) => (0.5 + x / full) * c.width, x0 = Math.max(0, u(at - t.width * k / 2)), d = c.getContext('2d').getImageData(x0, c.height * 0.83, Math.max(1, t.width * k / full * c.width), c.height * 0.12).data; let q = [0, 0, 0, 0]; for (let i = 0; i < d.length; i += 64) { q[0] += d[i]; q[1] += d[i + 1]; q[2] += d[i + 2]; q[3]++; }
  const behind = '#' + new THREE.Color().setRGB(q[0] / q[3] / 255, q[1] / q[3] / 255, q[2] / q[3] / 255, THREE.SRGBColorSpace).getHexString(), color = bestOn(casing.colors, behind);
  const m = mesh(raise(t.contours.map((o) => o.map(([x, y]) => [x * k, y * k])), 0.16, Math.min(0.035, k * 0.03)), mat({ color, roughness: 0.45 })); m.rotation.x = Math.PI / 2; m.position.set(at, 2.27 - (t.top + t.low) * k / 2, 4.17); return m;
}

export function addScrews(g, xs, v, y) {
  const head = mat({ color: '#CFC8B6', metalness: 1, roughness: 0.32 }), dark = mat({ color: '#14130f', roughness: 0.8 });
  xs.forEach((x, i) => { const t = 0.5 + i * 0.7, w = 0.075, l = 0.24, cross = [[w, w], [w, l], [-w, l], [-w, w], [-l, w], [-l, -w], [-w, -w], [-w, -l], [w, -l], [w, -w], [l, -w], [l, w]];
    const s = mesh(new Solid().block(circle(0.37, 32), -0.3, -0.04, 0.09, { holes: [{ c: flip(cross), r: 0.015, y: -0.1 }] }), head), d = mesh(new Solid().cap(circle(0.3, 20), -0.09), dark, false);
    s.position.set(x, y, -v); d.position.copy(s.position); s.rotation.y = d.rotation.y = t; g.add(s, d); });
}
export function canvasTexture(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }

export function rocker() {
  const c = [], w = 0.68, r = 0.1, dish = (z) => 0.1 + 0.2 * z * z; // side view: z across, y up
  c.push([-w, -1.3], [w, -1.3]); for (let i = 0; i <= 5; i++) { const a = i / 5 * Math.PI / 2; c.push([w - r + r * Math.cos(a), dish(w) - r + r * Math.sin(a)]); }
  for (let i = 1; i < 14; i++) { const z = (w - r) * (1 - 2 * i / 14); c.push([z, dish(z)]); } for (let i = 0; i <= 5; i++) { const a = Math.PI / 2 + i / 5 * Math.PI / 2; c.push([-w + r + r * Math.cos(a), dish(w) - r + r * Math.sin(a)]); }
  return new Solid().block(c, 0, 2.3, 0.08, { bottom: 0.08, floor: true }).bend(([p, h, q], [m, n, o]) => [[h - 1.15, -q, -p], [n, -o, -m]]).geometry();
}

export function plugGeometry() {
  // sections up the plug: height, half width, half depth, squareness
  const rows = [[0, 1.24, 1.02, 6], [0.05, 1.34, 1.12, 6], [0.14, 1.4, 1.17, 6], [0.8, 1.42, 1.18, 5.4], [1.45, 1.38, 1.14, 4.8], [2.3, 1.12, 0.95, 3.6], [3.05, 0.86, 0.78, 2.7], [3.4, 0.74, 0.7, 2.2], [3.56, 0.62, 0.6, 2], [3.6, 0.52, 0.52, 2]];
  const n0 = rows.length, slope = (k, i) => { if (i === 0 || i === n0 - 1) return 0; const a = (rows[i][k] - rows[i - 1][k]) / (rows[i][0] - rows[i - 1][0]), b = (rows[i + 1][k] - rows[i][k]) / (rows[i + 1][0] - rows[i][0]); return a * b <= 0 ? 0 : 2 * a * b / (a + b); };
  const at = (y) => { let i = 0; while (i < n0 - 2 && y > rows[i + 1][0]) i++; const p = rows[i], q = rows[i + 1], h = q[0] - p[0], t = (y - p[0]) / h, t2 = t * t, t3 = t2 * t; return [1, 2, 3].map((k) => (2 * t3 - 3 * t2 + 1) * p[k] + (t3 - 2 * t2 + t) * h * slope(k, i) + (-2 * t3 + 3 * t2) * q[k] + (t3 - t2) * h * slope(k, i + 1)); };
  const ys = []; for (let i = 0; i < rows.length - 1; i++) { const n = i > 1 && i < 7 ? 8 : 2; for (let k = 0; k < n; k++) ys.push(rows[i][0] + (rows[i + 1][0] - rows[i][0]) * k / n); } ys.push(3.6);
  const body = new Solid().skin(64, ys.length - 1, (u, v) => { const y = ys[Math.round(v * (ys.length - 1))], [a, b, e] = at(y), t = u * TAU, c = Math.cos(t), s = Math.sin(t), p = 2 / e; return [a * Math.sign(c) * Math.abs(c) ** p, y, -b * Math.sign(s) * Math.abs(s) ** p]; });
  const base = Array.from({ length: 64 }, (_, i) => { const t = i / 64 * TAU, c = Math.cos(t), s = Math.sin(t), p = 2 / 6; return [1.24 * Math.sign(c) * Math.abs(c) ** p, 1.02 * Math.sign(s) * Math.abs(s) ** p]; }); body.cap(base, 0, { down: true });
  // strain relief: a sleeve with four molded grooves
  const n = 90; body.skin(28, n, (u, v) => { const y = 3.5 + v * 1.75, g = 0.5 - 0.5 * Math.cos(clamp((y - 3.72) / 1.2, 0, 1) * TAU * 4), r = 0.52 - 0.12 * v - 0.1 * g ** 3 - (v > 0.97 ? (v - 0.97) * 2 : 0), t = u * TAU; return [r * Math.cos(t), y, -r * Math.sin(t)]; });
  return body.geometry();
}
export function pinsGeometry() {
  const b = new Solid(), blade = (x, w, l) => { const s = new Solid().block(roundRect(w, 0.16, 0.02, 2), 0, l, 0.05); return s.bend(([a, y, z], [p, q, r]) => [[x + z, -y, a - 0.5], [r, -q, p]]); };
  for (const s of [blade(-0.76, 0.78, 1.6), blade(0.76, 0.64, 1.6)]) { b.pos.push(...s.pos); b.nor.push(...s.nor); b.uv.push(...s.uv); }
  b.skin(18, 16, (u, v) => { const y = v < 0.7 ? -v / 0.7 * 1.62 : -1.62 - 0.24 * Math.sin((v - 0.7) / 0.3 * Math.PI / 2), r = v < 0.7 ? 0.24 : 0.24 * Math.cos((v - 0.7) / 0.3 * Math.PI / 2), t = -u * TAU; return [r * Math.cos(t), y, 0.75 - r * Math.sin(t)]; });
  return b.geometry();
}
function flagGeometry(W = 4.9) {
  // a wrap-around label: sleeve on the cable, tail pressed flat, a slight curl
  const b = new Solid(), H = 1.9, n = 14, f = (x) => 0.09 * Math.sin(x / W * 2.2);
  for (const side of [1, -1]) for (let i = 0; i < n; i++) { const x0 = 0.1 + W * i / n, x1 = 0.1 + W * (i + 1) / n, z0 = f(x0) + side * 0.035, z1 = f(x1) + side * 0.035, u0 = i / n, u1 = (i + 1) / n, N = [0, 0, side], a = [x0, -H / 2, z0], c = [x1, -H / 2, z1], d = [x1, H / 2, z1], e = [x0, H / 2, z0];
    const uv = (u, v) => [u, side > 0 ? v : 1 - v];
    if (side > 0) { b.tri(a, c, d, N, N, N, uv(u0, 0), uv(u1, 0), uv(u1, 1)); b.tri(a, d, e, N, N, N, uv(u0, 0), uv(u1, 1), uv(u0, 1)); } else { b.tri(a, d, c, N, N, N, uv(u0, 0), uv(u1, 1), uv(u1, 0)); b.tri(a, e, d, N, N, N, uv(u0, 0), uv(u0, 1), uv(u1, 1)); } }
  for (const s of [1, -1]) for (let i = 0; i < n; i++) { const x0 = 0.1 + W * i / n, x1 = 0.1 + W * (i + 1) / n, y = s * H / 2, N = [0, s, 0], a = [x0, y, f(x0) + 0.035], c = [x1, y, f(x1) + 0.035], d = [x1, y, f(x1) - 0.035], e = [x0, y, f(x0) - 0.035], z = [0.02, 0.02]; if (s > 0) { b.tri(a, c, d, N, N, N, z, z, z); b.tri(a, d, e, N, N, N, z, z, z); } else { b.tri(a, d, c, N, N, N, z, z, z); b.tri(a, e, d, N, N, N, z, z, z); } }
  { const x = 0.1 + W, y = H / 2, N = [1, 0, 0], z = [0.02, 0.02], q = f(x); b.tri([x, -y, q + 0.035], [x, -y, q - 0.035], [x, y, q - 0.035], N, N, N, z, z, z); b.tri([x, -y, q + 0.035], [x, y, q - 0.035], [x, y, q + 0.035], N, N, N, z, z, z); }
  b.skin(24, 1, (u, v) => [0.42 * Math.cos(u * TAU), -H / 2 + v * H, -0.42 * Math.sin(u * TAU)]);
  for (let i = b.uv.length - 24 * 12; i < b.uv.length; i++) b.uv[i] = 0.02;
  b.cap(circle(0.42, 24), H / 2); b.cap(circle(0.42, 24), -H / 2, { down: true }); return b.geometry();
}
function flag(name, room = 5.2) {
  const px = 210, max = room, font = (c, s) => { try { c.fontStretch = 'expanded'; } catch {} c.font = `800 ${s}px Archivo`; }, probe = document.createElement('canvas').getContext('2d'); font(probe, 290);
  const wide = probe.measureText(name).width, size = Math.min(290, 290 * (max * px - 130) / wide), text = wide * size / 290, W = (text + 130) / px;
  const map = canvasTexture(Math.round(W * px), Math.round(1.9 * px), (c, w, h) => { c.fillStyle = '#FBF7EC'; c.fillRect(0, 0, w, h); c.fillStyle = '#141412'; font(c, size); c.fillText(name, 62, h / 2 + size * 0.345); });
  return mesh(flagGeometry(W), mat({ map, roughness: 0.55 }));
}

// ---------- studio: lights, environment, and a picture that keeps getting cleaner while nothing moves ----------
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
const FSQ_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
export class Studio {
  constructor(canvas, { maxDpr = 2, live = 6, clean = 72, dark = false, fade = [0, 0, 0, 0], reach = 25 } = {}) {
    const r = this.r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: 'high-performance' });
    r.setClearColor(0x000000, 0); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.NoToneMapping;
    this.maxDpr = maxDpr; this.live = live; this.clean = clean; this.count = 0; this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(16, 2, 10, 260);
    const s = this.scene; s.environmentIntensity = 0.62; this.dark = dark;
    this.key = this.sun(2048, reach); this.domes = [this.sun(1024, reach + 2), this.sun(1024, reach + 2)];
    s.add(this.sky = new THREE.HemisphereLight('#ffffff', '#ffffff', 0.55)); const fill = new THREE.DirectionalLight('#ffffff', 0.62); fill.position.set(14, 16, 40); s.add(fill); this.fill = 0.62 * 16 / Math.hypot(14, 16, 40) / Math.PI;
    this.shade = new THREE.Color('#000000'); this.stand(dark ? '#1F1F1D' : '#FFE600');
    const g = new THREE.MeshLambertMaterial({ color: '#fff', transparent: true, depthWrite: false }); g.envMapIntensity = 0;
    // uFade: shadows die out before these edges (left, right, bottom, top)
    this.uFull = { value: 1 }; this.uRes = { value: new THREE.Vector2(1, 1) }; this.uFade = { value: new THREE.Vector4(...fade) }; g.onBeforeCompile = (p) => { p.uniforms.uFull = this.uFull; p.uniforms.uRes = this.uRes; p.uniforms.uFade = this.uFade; p.uniforms.uShade = { value: this.shade }; p.fragmentShader = p.fragmentShader.replace('void main() {', 'uniform float uFull; uniform vec3 uShade; uniform vec2 uRes; uniform vec4 uFade;\nvoid main() {').replace('#include <opaque_fragment>', 'float lit = clamp(reflectedLight.directDiffuse.r / uFull, 0.0, 1.0); vec2 e = gl_FragCoord.xy / uRes; vec4 d = vec4(e.x, 1.0 - e.x, e.y, 1.0 - e.y) / max(uFade, vec4(1e-5)); float edge = min(min(d.x, d.y), min(d.z, d.w)); gl_FragColor = vec4(uShade, clamp((1.0 - lit - 0.025) / 0.975, 0.0, 1.0) * smoothstep(0.0, 1.0, edge));'); };
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), g); this.ground.rotation.x = -Math.PI / 2; this.ground.receiveShadow = true; s.add(this.ground);
    const type = r.extensions.has('EXT_color_buffer_float') ? THREE.FloatType : THREE.HalfFloatType, t = (o = {}) => new THREE.WebGLRenderTarget(4, 4, { type, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, ...o });
    this.full = { k: 1, shot: t({ type: THREE.HalfFloatType, depthBuffer: true }), sum: [t(), t()] };
    const q = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }; this.quick = { k: 0.5, shot: t({ ...q, depthBuffer: true }), sum: [t(q), t(q)] }; this.set = this.full;
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quadScene = new THREE.Scene(); this.quadScene.add(this.quad); this.quadCam = new THREE.Camera(); this.quad.frustumCulled = false;
    const m = (u, f) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: FSQ_VERT, fragmentShader: 'varying vec2 vUv;' + f, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    this.mix = m({ a: { value: null }, b: { value: null }, k: { value: 1 } }, 'uniform sampler2D a, b; uniform float k; void main(){ gl_FragColor = mix(texture2D(a, vUv), min(texture2D(b, vUv), vec4(12.0, 12.0, 12.0, 1.0)), k); }');
    this.out = m({ a: { value: null } }, `uniform sampler2D a;
      vec3 tone(vec3 c){ float x = min(c.r, min(c.g, c.b)); float o = x < 0.08 ? x - 6.25 * x * x : 0.04; c -= o; float p = max(c.r, max(c.g, c.b)); const float s = 0.72; if (p < s) return c; float d = 1.0 - s; float n = 1.0 - d * d / (p + d - s); c *= n / p; float g = 1.0 - 1.0 / (0.12 * (p - n) + 1.0); return mix(c, vec3(n), g); }
      vec3 enc(vec3 c){ return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0031308)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){ vec4 c = texture2D(a, vUv); if (c.a < 0.002) { gl_FragColor = vec4(0.0); return; } vec3 q = enc(clamp(tone(c.rgb / c.a), 0.0, 1.0)) + (hash(gl_FragCoord.xy) - 0.5) / 255.0; gl_FragColor = vec4(q * c.a, c.a); }`);
  }
  sun(size, half) { const l = new THREE.DirectionalLight('#fff', 1); l.castShadow = true; l.shadow.mapSize.set(size, size); const c = l.shadow.camera; c.left = c.bottom = -half; c.right = c.top = half; c.near = 1; c.far = 130; l.shadow.bias = -0.0004; l.shadow.normalBias = 0.03; l.shadow.radius = 1.4; this.scene.add(l, l.target); return l; }
  // the table's color lights the object from below and tints its shadow
  stand(color) {
    if (this.on === color) return; this.on = color; const c = new THREE.Color(color), h = {}; c.getHSL(h, THREE.SRGBColorSpace); this.scene.environment?.dispose(); this.scene.environment = this.environment(color);
    this.sky.groundColor.copy(c).lerp(new THREE.Color('#ffffff'), this.dark ? 0.06 : 0.42); if (this.dark) { this.shade.set('#000000'); return; }
    const warm = Math.max(0, 1 - Math.abs(h.h - 0.15) / 0.1); this.shade.setHSL((h.h - 0.066 * warm + 1) % 1, Math.min(1, h.s * (0.66 + 0.36 * warm)), h.l * (0.46 + 0.02 * warm), THREE.SRGBColorSpace);
  }
  environment(color) {
    const s = new THREE.Scene(), box = (w, h, x, y, z, c, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
    s.add(new THREE.Mesh(new THREE.SphereGeometry(60, 48, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { lo: { value: new THREE.Color(color) } }, vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'varying vec3 p; uniform vec3 lo; void main(){ vec3 up = mix(vec3(0.34), vec3(0.62), smoothstep(0.0, 0.9, p.y)); gl_FragColor = vec4(mix(lo * 0.8, up, smoothstep(-0.06, 0.05, p.y)), 1.0); }' })));
    box(26, 16, -24, 26, -10, '#fffaf0', 7); box(50, 3.4, 8, 20, -36, '#ffffff', 7); box(9, 26, 40, 14, 12, '#ffffff', 2.2); box(44, 16, 4, 20, 40, '#ffffff', 2.4);
    const p = new THREE.PMREMGenerator(this.r), t = p.fromScene(s, 0.012).texture; p.dispose(); return t;
  }
  size() {
    const c = this.r.domElement, w = c.clientWidth, h = c.clientHeight, base = Math.min(h, this.base?.() || h), d = Math.min(this.maxDpr, devicePixelRatio || 1); if (!w || !h) return false;
    if (w !== this.w || h !== this.h || d !== this.d || base !== this.b) { this.w = w; this.h = h; this.d = d; this.b = base; this.r.setPixelRatio(d); this.r.setSize(w, h, false); for (const s of [this.full, this.quick]) { const k = s === this.quick ? Math.min(1, Math.max(s.k, 1 / d)) : 1; s.W = Math.round(w * d * k); s.H = Math.round(h * d * k); s.shot.setSize(s.W, s.H); s.sum.forEach((t) => t.setSize(s.W, s.H)); } this.cam.aspect = w / base; this.cam.updateProjectionMatrix(); this.count = 0; return true; }
    return false;
  }
  light(i) {
    const a = halton(i + 1, 2) * TAU, q = Math.sqrt(halton(i + 1, 3)) * 9; this.key.position.set(-36 + q * Math.cos(a) * 0.8, 52, -20 + q * Math.sin(a) * 1.3); this.key.intensity = 2.0;
    let full = this.fill + 2.0 * this.key.position.y / this.key.position.length() / Math.PI;
    this.domes.forEach((l, k) => { const n = i * 2 + k + 1, y = 0.17 + 0.83 * ((halton(n, 2) + k * 0.5) % 1), t = halton(n, 5) * TAU + k * 2.4, r = Math.sqrt(1 - y * y); l.position.set(r * Math.cos(t) * 60, y * 60, r * Math.sin(t) * 60); l.intensity = 0.62; full += 0.62 * y / Math.PI; });
    this.uFull.value = full;
  }
  start(set) { this.set = set; this.count = 0; const soft = set === this.quick ? 7 : 1.6; for (const l of this.domes) l.shadow.radius = soft; }
  sample() {
    const i = this.count, { r } = this, { W, H, shot, sum } = this.set; this.uRes.value.set(W, H); this.light(i); const B = H * this.b / this.h; this.cam.setViewOffset(W, B, halton(i + 1, 2) - 0.5, B - H + halton(i + 1, 3) - 0.5, W, H);
    r.setRenderTarget(shot); r.clear(); r.render(this.scene, this.cam); this.cam.clearViewOffset();
    const u = this.mix.uniforms; this.quad.material = this.mix; u.a.value = sum[0].texture; u.b.value = shot.texture; u.k.value = 1 / (i + 1); r.setRenderTarget(sum[1]); r.render(this.quadScene, this.quadCam); sum.reverse(); this.count++;
  }
  present() { this.quad.material = this.out; this.out.uniforms.a.value = this.set.sum[0].texture; this.r.setRenderTarget(null); this.r.render(this.quadScene, this.quadCam); }
}

// ---------- the strip itself ----------
export class PowerStrip {
  // views: how the camera stands for a wide and a tall box
  constructor(canvas, { view, casing, layout = STANDARD, name, names = null, plugs = [], still = false, onChange = () => {}, onReady = null, dark = false, reduced = false, live = 6, maxDpr = 2 } = {}) {
    Object.assign(this, { canvas, view, onChange, onReady, reduced, still, layout, title: name, names }); this.loop = this.loop.bind(this); this.studio = new Studio(canvas, { live, dark, maxDpr, fade: view.fade, reach: view.reach }); this.studio.base = () => canvas.parentElement?.clientHeight; const s = this.studio.scene;
    this.turn = view.yaw; this.spin = 0; this.root = new THREE.Group(); this.root.rotation.y = this.turn; s.add(this.root); this.busy = new Set(); this.plugs = [];
    this.mats = { cord: mat({ color: '#1B1A18', roughness: 0.55 }), dark: mat({ color: '#070706', roughness: 0.95 }), rubber: mat({ color: casing.colors.base, roughness: 0.7 }), boot: mat({ color: '#23221F', roughness: 0.7 }), body: phys({ color: casing.colors.body, roughness: 0.38, clearcoat: 0.35, clearcoatRoughness: 0.3 }), face: mat({ color: '#FBF7EC', roughness: 0.34 }), rocker: phys({ color: '#161513', roughness: 0.42, clearcoat: 0.3, clearcoatRoughness: 0.3, envMapIntensity: 0.55 }), pin: mat({ color: '#E5DCC6', metalness: 1, roughness: 0.26 }) };
    this.geo = { plug: plugGeometry(), pins: pinsGeometry() }; this.build(); this.setCasing(casing); plugs.forEach((p) => this.addPlug(p));
    this.cord = new Cable(0.44, 150, 18, this.mats.cord); s.add(this.cord.mesh); this.place();
  }
  // everything that depends on how long the strip is and where its outlets are
  build() {
    const { xs, half } = this.layout, g = this.root; if (this.core) { this.core.traverse((o) => o.geometry?.dispose()); g.remove(this.core); this.cut.skin.dispose(); this.cut.rest.dispose(); }
    const c = this.core = new THREE.Group(); g.add(c); this.cut = shell(this.layout);
    c.add(mesh(new Solid().block(roundRect(half * 2 - 0.35, 8.05, 0.85, 10), 0, 0.95, 0.08, { bottom: 0.05, floor: true }), this.mats.rubber), mesh(new Solid().block(roundRect(half * 2 - 1.3, 7.1, 0.7, 6), 0.5, 1.5, 0.12), this.mats.rubber));
    const well = new Solid(), face = new Solid(), was = this.rockers || []; this.rockers = [];
    const rg = rocker(), line = new Solid().block(roundRect(1.34, 0.24, 0.115, 6), 0, 0.03, 0.01).geometry(); this.glowTex ??= canvasTexture(256, 128, (c, w, h) => { const q = c.createRadialGradient(0, 0, 0, 0, 0, 1); q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(0.35, 'rgba(255,255,255,.42)'); q.addColorStop(0.7, 'rgba(255,255,255,.1)'); q.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = '#000'; c.fillRect(0, 0, w, h); c.translate(w / 2, h / 2); c.scale(w / 2, h / 2); c.fillStyle = q; c.fillRect(-1, -1, 2, 2); });
    this.spillTex ??= (() => { const t = canvasTexture(256, 192, (c, w, h) => { const q = c.createRadialGradient(0, 0, 0, 0, 0, 1); [[0, 255], [0.3, 214], [0.45, 138], [0.62, 64], [0.8, 18], [1, 0]].forEach(([a, v]) => q.addColorStop(a, `rgb(${v},${v},${v})`)); c.fillStyle = '#000'; c.fillRect(0, 0, w, h); c.translate(w / 2, h / 2); c.scale(w / 2, h / 2); c.fillStyle = q; c.fillRect(-1, -1, 2, 2); }); t.colorSpace = THREE.NoColorSpace; return t; })();
    xs.forEach((x, i) => {
      face.block(outletFace(1.94, 1.62, x, SOCKET_V), 1.2, 3.42, 0.09, { holes: outletHoles(x, SOCKET_V).map((c) => ({ c: flip(c), r: 0.035, y: 3.36 })) }); outletHoles(x, SOCKET_V).forEach((c) => well.sweep(flip(c), [[[0, 2.3, 1, 0], [0, 3.37, 1, 0]]])); well.cap(outletFace(1.6, 1.4, x, SOCKET_V), 2.4); well.cap(roundRect(2.5, 1.5, 0.1, 3, x, SWITCH_V), 2.6);
      const p = new THREE.Group(); p.position.set(x, TOP - 0.02, -SWITCH_V); const body = mesh(rg, this.mats.rocker), glow = mat({ color: '#2B2A26', emissive: '#FFF08A', emissiveIntensity: 0, roughness: 0.4 }), l = mesh(line, glow, false); l.position.set(0, 0.112, 0);
      const add = (w, d, y, cy) => { const h = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.glowTex, color: '#FFD400', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); h.position.y = y; return h; };
      const halo = add(2.26, 1.3, 0.21), spill = add(7.6, 5.6, TOP + 0.02); spill.material.blending = THREE.NormalBlending; spill.material.map = null; spill.material.alphaMap = this.spillTex; spill.position.set(x, TOP + 0.05, -SWITCH_V); spill.renderOrder = 2; p.add(body, l, halo); p.rotation.x = -0.13; c.add(p, spill); this.rockers.push(Object.assign({ p, glow, halo, spill, on: 0, want: 0, state: 'live' }, was[i] ? { on: was[i].on, want: was[i].want, state: was[i].state } : {}));
    });
    c.add(mesh(face, this.mats.face), mesh(well, this.mats.dark, false));
    // where the cord leaves: a stepped boot
    const boot = new Solid().skin(28, 80, (u, v) => { const w = 0.5 - 0.5 * Math.cos(clamp((v - 0.3) / 0.62, 0, 1) * TAU * 4), r = (v < 0.06 ? 0.7 + v * 4 : 0.94) - 0.3 * smooth(0.12, 0.3, v) - 0.1 * v - 0.1 * w ** 3 - 0.1 * smooth(0.95, 1, v), t = u * TAU; return [half - 0.5 + v * 3.1, 1.95 + r * Math.sin(t), r * Math.cos(t)]; }); this.boot = mesh(boot, this.mats.boot); c.add(this.boot); this.boot.visible = !this.view.bare;
  }
  relayout(layout) { this.layout = layout; this.build(); this.setCasing(this.casing); }
  // the body with its label and its name, ready to be set down
  wear(casing) {
    const g = new THREE.Group(), tex = wrapTexture(casing, this.cut.full, !!this.names), m = phys({ color: '#ffffff', map: tex, roughness: 0.38, clearcoat: 0.35, clearcoatRoughness: 0.3 }), plain = phys({ color: casing.colors.body, roughness: 0.42 }), { xs, half } = this.layout;
    g.add(mesh(this.cut.skin, m), mesh(this.cut.rest, plain)); addScrews(g, [0.95 - half, half - 0.95], 0, TOP - 0.1);
    if (this.names) this.names.forEach((n, i) => n && g.add(nameOn(casing, tex, this.cut.full, n, xs[i], (i && this.view.nameNext) || this.view.nameRoom || 5.4, this.view.nameCap || 1.3))); else if (!this.view.bare) g.add(nameOn(casing, tex, this.cut.full, this.title || casing.event, 0, half * 2 - 4.4, 1.16));
    return g;
  }
  colorIn(casing) { this.casing = casing; this.mats.rubber.color.set(casing.colors.base); this.studio.stand(this.studio.dark ? casing.colors.hubGround : casing.colors.ground); this.hue = { live: [new THREE.Color(casing.colors.live).lerp(new THREE.Color('#ffffff'), 0.5), new THREE.Color(casing.colors.live).lerp(new THREE.Color('#FF9A00'), casing.colors.live.toUpperCase() === '#FFE600' ? 0.12 : 0), 4.2], needs: [new THREE.Color(NEEDS), new THREE.Color(NEEDS), 1.7], none: [new THREE.Color(0), new THREE.Color(0), 0] }; }
  setCasing(casing) { if (this.shell) this.drop1(this.shell); this.shell = this.wear(casing); this.root.add(this.shell); this.colorIn(casing); this.wake(); }
  drop1(g) { this.root.remove(g); g.traverse((o) => { if (o.isMesh) { if (o.geometry !== this.cut.skin && o.geometry !== this.cut.rest) o.geometry.dispose(); o.material.map?.dispose(); o.material.dispose(); } }); }
  addPlug({ name, color, socket = null, rest, exit, land }) {
    const m = phys({ color, emissive: color, emissiveIntensity: 0, roughness: 0.36, clearcoat: 0.3, clearcoatRoughness: 0.3 }), g = new THREE.Group(), body = mesh(this.geo.plug, m), pins = mesh(this.geo.pins, this.mats.pin); g.add(body, pins); this.studio.scene.add(g);
    const cable = new Cable(0.33, this.view.rope ? 190 : 110, 16, m); this.studio.scene.add(cable.mesh);
    const tag = flag(name, this.view.flagRoom); this.studio.scene.add(tag);
    const p = { name, color, mat: m, slide: 0, trip: 0, lie: V(...land.at), g, cable, flag: tag, socket, rest, exit, land, up: socket === null ? 0 : 1, pos: socket === null ? V(...rest.at) : this.seat(socket) };
    this.plugs.push(p); if (socket !== null) this.light(socket, 1, true); return p;
  }
  removePlug(p) { this.studio.scene.remove(p.g, p.cable.mesh, p.flag); this.plugs = this.plugs.filter((q) => q !== p); }
  seat(i, lift = 0) { return V(this.layout.xs[i], 3.46 + lift, -SOCKET_V).applyEuler(this.root.rotation).add(this.root.position); }
  light(i, on, now, state = 'live') { const r = this.rockers[i]; if (on || state === 'needs') r.state = state; r.want = on; if (now) r.on = on; this.wake(); }
  place() {
    const { studio: s, view, root } = this; root.rotation.y = this.turn; root.position.y = -(this.dip || 0); root.updateMatrixWorld(true);
    const e = view.elev * Math.PI / 180, c = s.cam; c.fov = view.fov; c.near = view.near || Math.max(10, view.dist - 60); c.far = view.far || view.dist + 150; c.position.set(view.aim[0], view.aim[1] + Math.sin(e) * view.dist, view.aim[2] + Math.cos(e) * view.dist); c.lookAt(...view.aim); c.updateProjectionMatrix(); c.updateMatrixWorld(true);
    for (const r of this.rockers) { const [a, b, k] = this.hue[r.state], g = r.state === 'needs' ? 1 : r.on; r.p.rotation.x = -0.13 + 0.26 * r.on; r.glow.emissive.copy(a); r.glow.emissiveIntensity = k * g; r.halo.material.color.copy(b); r.halo.material.opacity = 0.55 * g; r.spill.material.color.copy(b).multiplyScalar(1.15); r.spill.material.opacity = (view.spill || 0) * g; }
    const q0 = new THREE.Quaternion(), qr = new THREE.Quaternion(), M = root.matrixWorld;
    for (const p of this.plugs) {
      if (!p.moving) { p.up = p.socket !== null ? 1 : 0; if (p.socket !== null) p.pos.copy(this.seat(p.socket)); else { const [x, y, z] = p.rest.at; p.pos.set(x, y, Math.max(z, 4.2 / Math.cos(this.turn) - x * Math.tan(this.turn) + 1.9)); } } qr.setFromEuler(new THREE.Euler(Math.PI / 2, p.rest.turn, 0, 'YXZ')); p.g.quaternion.slerpQuaternions(qr, new THREE.Quaternion().setFromEuler(new THREE.Euler(p.lean || 0, this.turn, (p.lean || 0) * 0.5, 'YXZ')), p.up); p.g.position.copy(p.pos); p.g.updateMatrixWorld(true);
      const T = V(0, 5.1, 0).applyMatrix4(p.g.matrixWorld), d = V(0, 1, 0).transformDirection(p.g.matrixWorld), high = clamp((T.y - 1) / 7, 0, 1);
      const L = p.lie.clone().lerp(V(...(p.land.low || p.land.at)), 1 - high), X = V(...p.exit); if (p.socket === null || p.moving) L.x -= (p.trip || 0) * 9 * Math.sin(Math.PI * high); L.x += p.slide || 0; X.x += p.slide || 0; const out = X.clone().sub(L).setY(0).normalize(), k = 2 + (view.arch ? 4.4 : 3.4) * high, reach = T.distanceTo(L);
      const side = V(...(p.land.dir || out.toArray())).normalize();
      if (this.rope) { p.cable.through(this.rope.smooth()); } else p.cable.set([[T, T.clone().addScaledVector(d, k + 0.12 * reach), L.clone().addScaledVector(side, -reach * (view.arch || 0.42)), L], [L, L.clone().addScaledVector(side, 7), X.clone().addScaledVector(out, -7), X]], [1.5, 1]);
      const q = this.rope ? 6 : p.up > 0.5 ? 5 : 4, at = p.cable.pts[q], t = p.cable.tan[q], f = V(...(p.rest.flag || [1, 0, 0])).lerp(V(1, 0, 0).applyAxisAngle(V(0, 1, 0), (view.flag ?? view.yaw) + (this.turn - view.yaw) * 0.6), p.up).normalize(); f.addScaledVector(t, -f.dot(t)).normalize(); const n = V(0, 0, 0).crossVectors(f, t); p.flag.position.copy(at); p.flag.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f, t, n));
    }
    if (view.cordOff) { const A = V(this.layout.half + 2.5, 1.9, 0).applyMatrix4(M), d = V(1, 0, 0).transformDirection(M), [bx, bz, ex, ez] = view.cordOff, B = V(bx, 0.44, bz), X = V(ex, 0.44, ez), o = X.clone().sub(B).normalize(); this.cord.set([[A, A.clone().addScaledVector(d, 3.5), B.clone().addScaledVector(o, -3.5), B], [B, B.clone().addScaledVector(o, 4), X.clone().addScaledVector(o, -4), X]], [1, 1]); }
    // the black cord: out of the end, onto the table, round the front and off the bottom of the picture
    if (view.cord) {
      const A = V(this.layout.half + 2.5, 1.9, 0).applyMatrix4(M), d = V(1, 0, 0).transformDirection(M), low = this.floor(0, -1.0), under = this.floor(0, -1.5), dn = under.clone().sub(low).normalize(), [bx, bz, r] = view.cord, B = V(bx, 0.44, bz);
      const ab = V(...(view.cordDir || [0, 0, 1])).normalize();
      this.cord.set([[A, A.clone().addScaledVector(d, 4), B.clone().addScaledVector(ab, -r), B], [B, B.clone().addScaledVector(ab, view.cordOut || r), low.clone().addScaledVector(dn, -(view.cordIn || 9)), low], [low, low.clone().addScaledVector(dn, 1), under.clone().addScaledVector(dn, -1), under]], [1.3, 1.6, 0.3]);
    }
  }
  floor(x, y) { const c = this.studio.cam, p = V(x, y, 0.5).unproject(c), d = p.sub(c.position).normalize(), t = (0.44 - c.position.y) / d.y; return c.position.clone().addScaledVector(d, t); }
  wake() { this.dirty = true; if (!this.running && this.loop && !this.still && !this.hidden) { this.running = true; this.last = 0; requestAnimationFrame(this.loop); } }
  loop(now) {
    if (this.hidden || this.dead) { this.running = false; return; }
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0.016, s = this.studio; this.last = now; const moving = this.step(dt);
    if (s.size()) this.dirty = true;
    if (moving || this.dirty) {
      this.place(); s.start(moving ? s.quick : s.full); this.dirty = false; this.rest = !moving; if (moving) { for (let i = 0; i < s.live; i++) s.sample(); s.present(); this.first(); }
      if (moving) { this.pace = (this.pace || 14) * 0.9 + dt * 100; if (this.pace > 23 && s.live > 2) { s.live--; this.pace = 15; } }
    } else if (!this.rest) { s.start(s.full); this.rest = true; }
    if (this.rest) { if (s.count >= s.clean) { this.running = false; return; } const n = s.count < 16 ? 4 : 3; for (let i = 0; i < n; i++) s.sample(); if (s.count >= 16) { s.present(); this.first(); } }
    requestAnimationFrame(this.loop);
  }
  first() { if (!this.seen) { this.seen = true; this.onReady?.(); } }
  // a timed move: fn gets 0..1
  tween(sec, delay, fn, done) { let t = -delay; const run = (dt) => { t += dt; if (t < 0) return true; const u = Math.min(1, t / sec); fn(u); if (u >= 1) { done?.(); return false; } return true; }; if (this.reduced || this.still) { fn(1); done?.(); this.wake(); return null; } this.busy.add(run); this.wake(); return run; }
  step(dt) {
    let moving = false;
    for (const b of [...this.busy]) { if (b(dt) === false) this.busy.delete(b); moving = true; }
    for (const r of this.rockers) if (r.on !== r.want) { const v = this.reduced ? 1 : dt / 0.085; r.on = r.want > r.on ? Math.min(r.want, r.on + v) : Math.max(r.want, r.on - v); moving = true; }
    if (this.held) moving = this.follow(dt) || moving;
    if (this.rope) moving = this.rope.run(dt, this) || moving;
    if (!this.turning) { if (Math.abs(this.spin) > 0.02 && !this.reduced) { const t = clamp(this.turn + this.spin * dt, ...this.view.range); if (t === this.turn) this.spin = 0; this.turn = t; this.spin *= Math.exp(-dt * 5.5); moving = true; } else this.spin = 0; }
    for (const p of this.plugs) { const spot = this.view.spots?.[p.socket ?? p.home]; if (spot) { const to = V(...spot.land.at), d = p.lie.distanceTo(to); if (d > 0.02) { p.lie.lerp(to, this.reduced ? 1 : Math.min(1, dt * 9)); moving = true; } else p.lie.copy(to); } }
    for (const p of this.plugs) { const w = p.hot ? 1 : 0; if (p.warm !== w) { p.warm = (p.warm || 0) + clamp(w - (p.warm || 0), -dt / 0.1, dt / 0.1); p.mat.emissiveIntensity = 0.26 * p.warm; moving = true; } }
    return moving;
  }
  flash(n = 4) { const s = this.studio; s.size(); this.place(); s.start(s.quick); for (let i = 0; i < n; i++) s.sample(); s.present(); this.rest = false; this.wake(); this.dirty = false; }
  render(samples) { const s = this.studio; s.size(); s.start(s.full); this.place(); for (let i = 0; i < samples; i++) s.sample(); s.present(); }

  // ---------- plugging in and out ----------
  plug(name) { return this.plugs.find((p) => p.name === name); }
  lit(p) { return p.socket !== null && !p.moving && this.rockers[p.socket].want === 1; }
  free() { return this.layout.xs.findIndex((_, i) => !this.plugs.some((p) => p.socket === i)); }
  tell(p) { this.onChange(p.name, this.lit(p), p); }
  toggle(name) { const p = this.plug(name); if (!p || p.moving) return; if (p.socket !== null) this.pull(p); else this.push(p, p.home ?? this.free()); }
  push(p, i, delay = 0) {
    if (i < 0 || i === undefined) return this.lay(p); if (this.plugs.some((q) => q !== p && q.socket === i)) i = this.free(); if (i < 0) return;
    const from = p.pos.clone(), up0 = p.up, over = 5.2, front = up0 < 0.5, near = Math.hypot(from.x - this.seat(i).x, from.z - this.seat(i).z); p.moving = true; p.socket = i;
    this.tween(0.18 + 0.36 * clamp(near / 9, 0, 1), delay, (u) => { const to = this.seat(i, over), g = (a, b) => smooth(a, b, u), top = Math.max(to.y, from.y) + (front ? 1.2 : 0); p.trip = front ? 1 : 0; p.pos.set(from.x + (to.x - from.x) * g(0, front ? 0.8 : 1), from.y + (top - from.y) * g(0, 0.55) + (to.y - top) * g(0.6, 1), from.z + (to.z - from.z) * g(front ? 0.4 : 0, 1)); p.up = up0 + (1 - up0) * smooth(0, 0.85, u); }, () => {
      this.tween(0.15, 0, (u) => { p.pos.copy(this.seat(i, over * (1 - (u < 0.55 ? 0.68 * (u / 0.55) ** 2 : 0.68 + 0.32 * ((u - 0.55) / 0.45)))));  }, () => { p.moving = false; p.trip = 0; p.up = 1; this.light(i, 1); this.tell(p); });
    });
  }
  pull(p, then) {
    const i = p.socket; this.light(i, 0); p.moving = true; p.socket = null; this.tell(p);
    this.tween(0.17, 0, (u) => { p.pos.copy(this.seat(i, 5.2 * u ** 1.8)); }, () => (then ? then() : this.lay(p)));
  }
  lay(p) {
    const from = p.pos.clone(), up0 = p.up, to = V(...p.rest.at), z = 4.2 / Math.cos(this.turn) - to.x * Math.tan(this.turn) + 1.9; to.z = Math.max(to.z, z); p.moving = true; p.socket = null; p.trip = 1;
    this.tween(0.24 + 0.16 * clamp(from.distanceTo(to) / 14, 0, 1), 0, (u) => { const e = u * u * (3 - 2 * u); p.pos.set(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * u ** 2.4, from.z + (to.z - from.z) * (1 - (1 - u) ** 2)); p.up = up0 * (1 - smooth(0, 0.9, u)); }, () => { p.moving = false; p.up = 0; });
  }
  // press a switch
  flick(i) { const r = this.rockers[i], p = this.plugs.find((q) => q.socket === i); this.light(i, r.want ? 0 : 1); if (p) this.tell(p); }

  // ---------- a new casing on the same insides ----------
  dress(casing, team) {
    if (casing.id === this.casing.id && !this.dressing) return; this.dressing = casing;
    if (this.reduced || this.still) { [...this.plugs].forEach((p) => this.removePlug(p)); this.rockers.forEach((_, i) => this.light(i, 0)); this.setCasing(casing); team.forEach((t) => this.addPlug(t)); this.dressing = null; this.wake(); return; }
    this.busy.clear(); if (this.old) { this.drop1(this.old); this.old = null; }
    const ease = (u) => u * u * (3 - 2 * u), old = this.shell, next = this.wear(casing); this.shell = next; this.old = old; this.tween(0.01, 0.34, () => {}, () => this.colorIn(casing));
    for (const p of [...this.plugs]) { const from = p.pos.clone(); if (p.socket !== null) this.light(p.socket, 0); p.socket = null; p.moving = true; this.tween(0.36, 0, (u) => { const a = u * u * (1.6 - 0.6 * u); p.slide = -46 * a; p.pos.set(from.x - 46 * a, from.y + 6 * (1 - (1 - u) ** 3), from.z - 4 * u * u); }, () => this.removePlug(p)); }
    this.tween(0.42, 0.14, (u) => { old.position.set(44 * smooth(0.25, 1, u) ** 1.4, 6.5 * ease(clamp(u / 0.6, 0, 1)), -3 * u); }, () => { this.drop1(old); if (this.old === old) this.old = null; });
    next.position.set(44, 6.5, -3); this.root.add(next);
    this.tween(0.46, 0.44, (u) => { const s = 1 - (1 - clamp(u / 0.7, 0, 1)) ** 3; next.position.set(44 * (1 - s), u < 0.62 ? 6.5 : 6.5 * (1 - ((u - 0.62) / 0.38) ** 2), -3 * (1 - s)); }, () => { next.position.set(0, 0, 0); this.dressing = null; });
    team.forEach((t, k) => this.arrive(this.addPlug({ ...t, socket: null }), t.socket, -46, 0.42 + k * 0.07));
  }

  // a plug comes in from the side of the table and drops home
  arrive(p, i, from, delay = 0, sec = 0.4) {
    const to = this.seat(i, 5.2); p.up = 1; p.moving = true; p.slide = from; p.pos.set(to.x + from, to.y, to.z); p.socket = i;
    this.tween(sec, delay, (u) => { const a = 1 - (1 - u) ** 2.6; p.slide = from * (1 - a); p.pos.set(to.x + from * (1 - a), to.y, to.z); }, () => this.tween(0.15, 0.03, (u) => p.pos.copy(this.seat(i, 5.2 * (1 - (u < 0.55 ? 0.68 * (u / 0.55) ** 2 : 0.68 + 0.32 * ((u - 0.55) / 0.45))))), () => { p.moving = false; p.up = 1; this.light(i, 1); this.tell(p); }));
  }

  // ---------- hands ----------
  listen() {
    const c = this.canvas, ray = new THREE.Raycaster(), P = new THREE.Vector2(); this.ray = ray;
    const aim = (e) => { const b = c.getBoundingClientRect(); const h = this.studio.b, y = e.clientY - (b.bottom - h); P.set((e.clientX - b.left) / b.width * 2 - 1, 1 - y / h * 2); ray.setFromCamera(P, this.studio.cam); this.at = [e.clientX - b.left, y]; };
    const hit = (e) => {
      aim(e); let best = null; const s = new THREE.Sphere(), q = V(0, 0, 0);
      for (const p of this.plugs) for (const [y, r] of [[1.5, 2.1], [4.2, 1.5], [6.4, 1.7]]) { s.center.set(0, y, 0).applyMatrix4(p.g.matrixWorld); s.radius = e.pointerType === 'touch' ? r + 0.5 : r; if (ray.ray.intersectSphere(s, q)) { const d = q.distanceTo(ray.ray.origin); if (!best || d < best.d) best = { d, plug: p }; } }
      for (const p of this.plugs) { const h = ray.intersectObject(p.flag, false)[0]; if (h && (!best || h.distance < best.d)) best = { d: h.distance, plug: p }; }
      if (best) return best;
      const m = this.root.matrixWorld.clone().invert(), l = ray.ray.clone().applyMatrix4(m), t = (TOP - l.origin.y) / l.direction.y, x = l.origin.x + l.direction.x * t, z = l.origin.z + l.direction.z * t;
      const HALF = this.layout.half, k = this.layout.xs.findIndex((sx) => Math.abs(x - sx) < 1.6 && Math.abs(z + SWITCH_V) < 1.2); if (k >= 0) return { rocker: k };
      return new THREE.Box3(V(-HALF - 1, 0, -4.8), V(HALF + 1, TOP, 4.8)).containsPoint(l.at(t, V(0, 0, 0))) || l.intersectsBox(new THREE.Box3(V(-HALF, 0, -4.4), V(HALF, TOP, 4.4))) ? { body: true } : null;
    };
    let down = null;
    c.addEventListener('pointerdown', (e) => { if (e.button) return; const h = hit(e); if (!h) return; down = { h, x: e.clientX, y: e.clientY, t: e.timeStamp, turn: this.turn, far: false, id: e.pointerId }; if (h.plug && !h.plug.moving) { this.grab = { p: h.plug, x: e.clientX, y: e.clientY }; } this.spin = 0; if (e.pointerType !== 'touch') { c.setPointerCapture(e.pointerId); e.preventDefault(); } });
    c.addEventListener('touchstart', (e) => { if (down?.h.plug) e.preventDefault(); }, { passive: false });
    c.addEventListener('pointermove', (e) => {
      if (!down) { if (e.pointerType === 'touch') return; const h = hit(e); for (const p of this.plugs) { const on = h?.plug === p; if (p.hot !== on) { p.hot = on; this.wake(); } } c.style.cursor = h?.plug ? 'grab' : h?.rocker !== undefined && !this.view.quiet ? 'pointer' : h?.body ? 'ew-resize' : ''; return; }
      aim(e); const dx = e.clientX - down.x, dy = e.clientY - down.y; if (!down.far && Math.hypot(dx, dy) > 7) down.far = true;
      if (!down.far) return;
      if (down.h.plug) { if (!this.held && !down.h.plug.moving) this.hold(down.h.plug); this.wake(); c.style.cursor = 'grabbing'; }
      else { const t = clamp(down.turn + dx * 0.0042, ...this.view.range), now = e.timeStamp; this.spin = this.turning ? 0.6 * this.spin + 0.4 * (t - this.turn) / Math.max(0.004, (now - down.t) / 1000) : 0; down.t = now; this.turn = t; this.turning = true; this.onTurn?.(); this.wake(); }
    });
    const up = (e) => { if (!down) return; const d = down; down = null; this.turning = false; c.style.cursor = ''; if (this.held) this.drop(); else if (!d.far && e.type !== 'pointercancel') { if (d.h.plug) this.toggle(d.h.plug.name); else if (d.h.rocker !== undefined && !this.view.quiet) this.flick(d.h.rocker); } else if (this.view.homing) this.home(); this.wake(); };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up); c.addEventListener('pointerleave', () => { this.plugs.forEach((p) => (p.hot = false)); this.wake(); });
  }
  hold(p) { this.onHold?.(p); if (p.socket !== null) { this.light(p.socket, 0); const i = p.socket; p.socket = null; p.from = i; this.tell(p); } p.moving = true; this.held = p; this.vel = V(0, 0, 0); this.over = null; }
  // the held plug swings after the pointer on a slanted sheet that runs from the table up over the sockets
  follow(dt) {
    const p = this.held, r = this.ray.ray, a = V(0, 1.2, 7), b = V(0, 9.4, -1.5), n = V(1, 0, 0).cross(b.clone().sub(a)).normalize(), to = V(0, 0, 0); if (!r.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(n, a), to)) return true;
    to.x = clamp(to.x, -21, 21); to.y = clamp(to.y - 2.2, 1.2, 15); let want = smooth(1.6, 5, to.y); this.over = null; let best = 3.4;
    const cam = this.studio.cam, wide = this.canvas.clientWidth, tall = this.studio.b, s = V(0, 0, 0); this.layout.xs.forEach((_, i) => { if (this.plugs.some((q) => q !== p && q.socket === i)) return; s.copy(this.seat(i, 1.5)).project(cam); const px = (s.x + 1) / 2 * wide, py = (1 - s.y) / 2 * tall, u = tall / 27, d = Math.hypot(px - this.at[0], (py - this.at[1]) * 0.75) / u; if (d < best) { best = d; this.over = i; } });
    if (this.over !== null) { to.copy(this.seat(this.over, 2.1)); want = 1; p.lean = 0; } else { const l = to.clone().applyMatrix4(this.root.matrixWorld.clone().invert()); if (Math.abs(l.x) < this.layout.half + 2 && Math.abs(l.z) < 6) to.y = Math.max(to.y, TOP + 2.2); }
    const w = 24, h = Math.min(dt, 0.02), N = Math.max(1, Math.ceil(dt / h)); for (let i = 0; i < N; i++) { const q = dt / N; this.vel.addScaledVector(to.clone().sub(p.pos), w * w * q).multiplyScalar(1 / (1 + 2 * w * q)); p.pos.addScaledVector(this.vel, q); } p.up += (want - p.up) * (1 - Math.exp(-dt * 14)); return true;
  }
  drop() { const p = this.held, i = this.over; this.held = null; if (i !== null && i !== undefined) { const from = p.pos.clone(), up0 = p.up; p.moving = true; p.socket = i; this.tween(0.16, 0, (u) => { const to = this.seat(i, 0), e = u * u; p.pos.set(from.x + (to.x - from.x) * Math.min(1, u * 2.5), from.y + (to.y - from.y) * e, from.z + (to.z - from.z) * Math.min(1, u * 2.5)); p.up = up0 + (1 - up0) * Math.min(1, u * 2.5); }, () => { p.moving = false; p.up = 1; this.light(i, 1); this.tell(p); }); } else this.lay(p); }
  // back to how it stood
  home() { const t0 = this.turn, t1 = this.view.yaw; this.tween(0.45, 0, (u) => { const e = u * u * (3 - 2 * u); this.turn = t0 + (t1 - t0) * e; }); }
}
