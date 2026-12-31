// One plug, one outlet, one cable with weight. Shared by the page and by the stills drawn ahead.
import { Vector3 } from './vendor/three.module.js';
import { PowerStrip, CABLES } from './strip.js';
import { Rope } from './rope.js';
import { CONNECT } from './scenes.js';
const OVER = [[-9.0, 12.4, 0], [-5.6, 9.0, 0.6], [-4.6, 4.4, 2.0], [-2.6, 3.0, 5.0], [-0.6, 0.4, 8.0], [2.4, 0.4, 11]];
const RIGHT = new Vector3(1, 0, 0.1);
export function connectScene(canvas, shape, casing, { reduced = false, still = false, people = [['Grace', 'sky'], ['Ada'], ['Linus']], ...on } = {}) {
  const C = CONNECT[shape], s = new PowerStrip(canvas, { view: { ...C.view }, layout: C.layout, names: [0, 1, 2].map((i) => people[i]?.[0] || ''), casing, reduced, still, ...on });
  const p = s.addPlug({ name: people[0][0], color: CABLES[people[0][1]], socket: null, home: 0, exit: C.rope.anchor, land: { at: [0, 0.33, 14], dir: [1, 0, 0] }, rest: C.plug.rest }); p.home = 0; s.place(); s.rope = new Rope(C.rope); s.rope.lean = null; s.rope.lay(s); s.cord.mesh.visible = false; s.boot.visible = false; s.place(); s.half = 1.2;
  // the hub knows she copied the line: the plug stands in the mouth of the outlet, not home yet
  s.ready = () => { if (p.socket !== null) return; const from = p.pos.clone(), up0 = p.up, over = 4.6, smooth = (a, b, u) => { const t = Math.min(1, Math.max(0, (u - a) / (b - a))); return t * t * (3 - 2 * t); }; p.moving = true; s.rope.lean = RIGHT;
    s.tween(0.62, 0, (u) => { const to = s.seat(0, over); p.pos.set(from.x + (to.x - from.x) * smooth(0, 0.85, u), from.y + (to.y - from.y) * smooth(0, 0.7, u), from.z + (to.z - from.z) * smooth(0.25, 1, u)); p.up = up0 + (1 - up0) * smooth(0.02, 0.85, u); p.lean = 0.075 * smooth(0.5, 1, u); }, () => s.tween(0.2, 0.02, (u) => { p.pos.copy(s.seat(0, over + (s.half - over) * u * u)); p.up = 1; }, () => { p.waiting = true; on.onStand?.(); })); };
  // its agent posted: the plug goes home, the strip takes the weight, then the switch
  s.home0 = () => { const from = p.waiting ? s.half : 4.6, lean = p.lean || 0; p.waiting = false; p.moving = true; p.socket = 0; s.tween(0.15, 0, (u) => { const k = u ** 2.4; p.up = 1; p.lean = lean * (1 - Math.min(1, u * 1.6)); p.pos.copy(s.seat(0, from * (1 - k))); }, () => { p.moving = false; p.lean = 0; s.thump(); }); };
  s.thump = () => { on.onSeat?.(); s.tween(0.17, 0, (u) => { s.dip = 0.075 * Math.sin(Math.PI * Math.min(1, u * 1.15)) * (1 - u); }, () => { s.dip = 0; }); s.tween(0.01, 0.085, () => {}, () => { s.light(0, 1); on.onLight?.(); }); };
  s.out = () => { s.light(0, 0); p.waiting = false; s.pull(p); };
  s.connected = () => { p.socket = 0; p.up = 1; p.pos.copy(s.seat(0)); s.light(0, 1, true); s.place(); s.rope.lean = RIGHT; s.rope.sag = OVER; s.rope.lay(s, 4); s.place(); };
  s.standing = () => { p.moving = true; p.up = 1; p.lean = 0.075; p.waiting = true; p.pos.copy(s.seat(0, s.half)); s.place(); s.rope.lean = RIGHT; s.rope.sag = OVER; s.rope.lay(s, 4); s.place(); };
  return s;
}
