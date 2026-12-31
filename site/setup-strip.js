// The strip between the plan and the places it touches: one outlet to a place, its cable running back to the laptop.
import { PowerStrip } from './strip.js';
import { portrait, layoutFor } from './hub-strip.js';
const PLUG = '#2B2A26', LEFT = 5.4; // units from the edge of the picture to the middle of the strip
export class SetupStrip {
  constructor(list, casing, { reduced }) {
    this.list = list; this.rows = [...list.children]; this.canvas = document.createElement('canvas'); this.box = document.createElement('div'); this.box.className = 'setup-strip'; this.box.setAttribute('aria-hidden', 'true'); this.box.append(this.canvas); list.after(this.box);
    const l = this.measure(); this.s = new PowerStrip(this.canvas, { view: this.view(), casing, layout: l, reduced, onChange: (_, lit, p) => { if (lit && this.rows[p.home].dataset.place !== this.now) this.s.light(p.home, 0); } }); this.s.root.position.z = l.mid; this.s.cord.mesh.visible = false;
    this.rows.forEach((r, i) => { if (!r.dataset.empty) this.plugIn(i, true); }); this.s.onReady = () => list.parentElement.classList.add('live'); this.s.wake();
    this.canvas.addEventListener('webglcontextlost', () => { this.s.dead = true; list.parentElement.classList.remove('live'); });
    new ResizeObserver(() => { const was = this.sign; const n = this.measure(); if (was !== this.sign) this.fit(n); }).observe(list);
    new IntersectionObserver(([e]) => { this.s.hidden = !e.isIntersecting; if (e.isIntersecting) this.s.wake(); }, { rootMargin: '200px' }).observe(this.box);
  }
  measure() {
    this.k = parseFloat(getComputedStyle(this.box).getPropertyValue('--k')) || 10; const up = 4.4 * this.k; Object.assign(this.box.style, { top: this.list.offsetTop - up + 'px', height: this.list.offsetHeight + up * 2.3 + 'px' }); const b = this.box.getBoundingClientRect(); this.tall = this.box.clientHeight; this.wide = this.box.clientWidth;
    this.at = this.rows.map((r) => { const q = r.getBoundingClientRect(); return Math.round((q.top + q.bottom) / 2 - b.top); }); this.sign = [this.k, this.tall, this.wide, ...this.at].join(); const l = layoutFor(this.at, this.tall, this.k); this.reach = Math.max(25, l.half + 8); return l;
  }
  view() { return { ...portrait(this.tall / this.k, this.reach), aim: [this.wide / this.k / 2 - LEFT, 0, 0] }; }
  way(z) { return { exit: [52, 0.33, z - 2.2], land: { at: [9.8, 0.33, z - 2.4], dir: [1, 0, 0.02] } }; }
  plugIn(i, now) { const { s } = this, p = s.addPlug({ name: '', color: PLUG, ...this.way(s.layout.xs[i] + s.root.position.z), rest: { at: [0, 1, 0], turn: 0 }, socket: null }); p.home = i; p.flag.visible = false; if (now) { p.socket = i; p.up = 1; s.light(i, 0, true); } else s.arrive(p, i, 30, 0, 0.62); return p; }
  fit(l) {
    const { s } = this; Object.assign(s.view, this.view()); for (const q of [s.studio.key, ...s.studio.domes]) { const c = q.shadow.camera; c.left = c.bottom = -this.reach; c.right = c.top = this.reach; c.updateProjectionMatrix(); }
    s.root.position.z = l.mid; s.relayout(l); s.plugs.forEach((p) => { const f = this.way(l.xs[p.home] + l.mid); p.exit = f.exit; p.land = f.land; p.lie.set(...f.land.at); }); s.flash();
  }
  // one switch on, the others off. The outlet for live updates gets its plug when somebody asks for it, ours stays empty and dark
  show(on) { this.now = on; this.rows.forEach((r, i) => { const want = r.dataset.place === on, has = this.s.plugs.some((p) => p.home === i); if (want && !has && r.dataset.place !== 'us') this.plugIn(i); else this.s.light(i, want ? 1 : 0, false, has ? 'live' : 'none'); }); }
}
