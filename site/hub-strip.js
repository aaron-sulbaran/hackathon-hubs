// The strip that stands beside "Who is on what", one outlet to a row. It is measured from the rows, so it grows when a row opens.
import { PowerStrip, CABLES } from './strip.js';
import { COLOR_OF } from './events.js';
export const K = 11, ELEV = 55; const RAD = ELEV * Math.PI / 180, SIN = Math.sin(RAD), COS = Math.cos(RAD), WIDE = 17;
export const portrait = (unitsHigh, reach) => ({ fov: 2 * Math.atan(unitsHigh / 2 / 2400) * 180 / Math.PI, elev: ELEV, dist: 2400, near: 2300, far: 2500, aim: [3.1, 0, 0], yaw: -Math.PI / 2, range: [-3, 0], flag: 0, bare: true, reach });
// rows: outlet centers in px from the top of a picture that is `tall` px high, at k px to the unit
export const layoutFor = (rows, tall, k) => { const z = rows.map((y) => ((y - tall / 2) / k + 3.7 * COS) / SIN), mid = (z[0] + z[z.length - 1]) / 2; return { xs: z.map((v) => v - mid), half: (z[z.length - 1] - z[0]) / 2 + 4.6, mid }; };
export const plugFor = (name, z) => ({ name, color: CABLES[COLOR_OF[name]], home: 0, exit: [40, 0.33, z - 2.2], land: { at: [9.8, 0.33, z - 2.4], dir: [1, 0, 0.02] }, rest: { at: [0, 1, 0], turn: 0 } });

export class HubStrip {
  constructor(list, casing, { reduced }) {
    this.list = list; this.box = document.createElement('div'); this.box.className = 'live-strip'; this.box.setAttribute('aria-hidden', 'true'); this.canvas = document.createElement('canvas'); this.box.append(this.canvas); list.append(this.box);
    this.rows = [...list.querySelectorAll('[data-who]')]; const l = this.measure();
    this.s = new PowerStrip(this.canvas, { view: portrait(this.tall / this.k, this.reach), casing, layout: l, dark: true, reduced }); this.s.root.position.z = l.mid; this.s.cord.mesh.visible = false;
    this.rows.forEach((r, i) => this.show(i, r.dataset.state, true)); this.s.onReady = () => list.classList.add('live'); this.s.wake();
    new ResizeObserver(() => { const was = this.tall + '|' + this.k + '|' + this.at.join(); const n = this.measure(); if (was === this.tall + '|' + this.k + '|' + this.at.join()) return; this.fit(n); }).observe(list);
    new IntersectionObserver(([e]) => { this.s.hidden = !e.isIntersecting; if (e.isIntersecting) this.s.wake(); }, { rootMargin: '200px' }).observe(this.box);
  }
  measure() { this.k = this.box.clientWidth / WIDE; const sc = this.k / K, top = this.box.getBoundingClientRect().top; this.tall = this.box.clientHeight; this.at = this.rows.map((r) => Math.round(r.getBoundingClientRect().top - top + 58 * sc)); const l = layoutFor(this.at, this.tall, this.k); this.reach = Math.max(25, l.half + 8); return l; }
  fit(l) {
    const { s } = this; Object.assign(s.view, portrait(this.tall / this.k, this.reach)); for (const q of [s.studio.key, ...s.studio.domes]) { const c = q.shadow.camera; c.left = c.bottom = -this.reach; c.right = c.top = this.reach; c.updateProjectionMatrix(); }
    s.root.position.z = l.mid; s.relayout(l); s.plugs.forEach((p) => { const f = plugFor(p.name, l.xs[p.socket] + l.mid); p.exit = f.exit; p.land = f.land; p.lie.set(...f.land.at); }); s.flash();
  }
  plug(i) { return this.s.plugs.find((p) => p.socket === i); }
  // state: none, working, quiet, blocked, done. The plug says connected, the light says posting now, orange says blocked.
  show(i, state, now) {
    const { s } = this, name = this.rows[i].dataset.who, z = s.layout.xs[i] + s.root.position.z; let p = this.plug(i);
    if (state === 'none') { if (p) s.removePlug(p); s.light(i, 0, now); return; }
    if (!p) { p = s.addPlug({ ...plugFor(name, z), socket: null }); p.flag.visible = false; if (now) { p.socket = i; p.up = 1; } else { s.arrive(p, i, 30, 0, 0.62); return; } }
    if (state === 'quiet') { s.rockers[i].state = 'live'; s.light(i, 0, now); } else if (state === 'blocked') { s.rockers[i].state = 'needs'; s.light(i, 0, now, 'needs'); } else { s.rockers[i].state = 'live'; s.light(i, 1, now); }
  }
}
