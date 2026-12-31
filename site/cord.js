// The page's cord: one path from the strip on the first screen to the plug at the end.
// It lies flat like a real one: straight runs, even bends, light from the upper left.
(() => {
  document.documentElement.classList.add('js'); document.getElementById('cord-narrow')?.replaceChildren();
  const svg = document.getElementById('cord'), q = (s) => document.querySelector(s), NS = 'http://www.w3.org/2000/svg';
  function draw() {
    const W = document.documentElement.clientWidth, box = document.body.getBoundingClientRect(), phone = W <= 760, at = (s) => { const r = q(s).getBoundingClientRect(); return { t: r.top - box.top, b: r.bottom - box.top, l: r.left, r: r.right, h: r.height, w: r.width }; };
    const stage = at('#stage'); if (stage.h < 40) return; const w = stage.h * (phone ? 0.0321 : 0.0303), plug = at('.cordend'), px = plug.l + plug.w * 0.367, cx = W / 2, row = at('#row'), rail = row.b - (phone ? 30 : 42); let P, R;
    // it hides under the board or the pasted line, comes out on the left, runs under the weekend and goes on down the right
    if (phone) { const x = W - 15, b = at('#board'), y = at('.setup').t + 46, m = (b.t + b.b) / 2; R = 26; P = [[cx, stage.b - 3], [cx, m], [15, m], [15, rail], [x, rail], [x, y], [15, y], [15, plug.t - R - 6], [px, plug.t - R - 6], [px, plug.t + plug.h * 0.33]]; }
    else { const x = W - 30, x0 = W > 1080 ? 30 : 17, b = at('#linebox'), m = (b.t + b.b) / 2; R = Math.min(64, W * 0.045); P = [[cx, stage.b - 3], [cx, m], [x0, m], [x0, rail], [x, rail], [x, plug.t - R - 10], [px, plug.t - R - 10], [px, plug.t + plug.h * 0.33]]; }
    const H = Math.round(q('main').getBoundingClientRect().bottom - box.top); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.style.height = H + 'px'; svg.replaceChildren();
    let on = svg; const el = (n, o) => { const p = document.createElementNS(NS, n); for (const k in o) p.setAttribute(k, o[k]); on.append(p); return p; };
    // even bends between straight runs
    const bend = (P, R) => { let d = ''; for (let i = 1; i < P.length - 1; i++) { const [a, b, c] = [P[i - 1], P[i], P[i + 1]], u = [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])], v = [Math.sign(c[0] - b[0]), Math.sign(c[1] - b[1])], r = Math.min(R, Math.hypot(b[0] - a[0], b[1] - a[1]) / 2, Math.hypot(c[0] - b[0], c[1] - b[1]) / 2); d += `L${b[0] - u[0] * r} ${b[1] - u[1] * r}A${r} ${r} 0 0 ${u[0] * v[1] - u[1] * v[0] > 0 ? 1 : 0} ${b[0] + v[0] * r} ${b[1] + v[1] * r}`; } return d + `L${P[P.length - 1].join(' ')}`; };
    // a round cable: stacked strokes, each a little nearer the light
    const cable = (P, R, w, tones, soft = 0, lift = 1) => { const d = bend(P, R), line = (stroke, k, dx, dy, o = 1, up = 0) => el('path', { d: `M${P[0][0]} ${P[0][1] - up}` + d, fill: 'none', stroke, 'stroke-width': w * k, 'stroke-opacity': o, transform: `translate(${w * dx} ${w * dy})` });
      [[1.5, .42, .07], [1.3, .4, .09], [1.1, .36, .13], [.95, .3, .2], [.95, .16, .34]].forEach(([k, s, o], i) => line('#7A3E00', k, s * lift, s * .72 * lift, o, w * s * .72 * lift + soft * (1.5 - i * .32)));
      tones.forEach(([c, k, s]) => line(c, k, -s, -s * .85)); };
    const black = [['#352D0E', 1, 0], ['#26231B', .9, 0], ['#302E29', .66, .1], ['#3D3B36', .46, .15], ['#494743', .22, .19]]; cable(P, R, w, black, stage.h * .02);
    // what hangs off it: each thing's own cable, and the small molded block where it joins, light on
    const tint = { pink: ['#E95A8A', '#F670A5', '#FA94B9'], sky: ['#1C8FD0', '#2FA6EE', '#5BBEF7'], green: ['#1C9F48', '#28CA6C', '#8AECA6'] }, slides = getComputedStyle(q('#row')).overflowX === 'auto', lw = Math.max(8, w * .42);
    const block = (x, y, a, b, r, dark, face) => { el('rect', { x: x - a / 2 + 4, y: y - b / 2 + 5, width: a, height: b, rx: r, fill: '#7A3E00', 'fill-opacity': .4 }); el('rect', { x: x - a / 2, y: y - b / 2, width: a, height: b, rx: r, fill: dark }); el('rect', { x: x - a / 2 + 1, y: y - b / 2 + 1, width: a - 4, height: b - 4, rx: r, fill: face }); };
    document.querySelectorAll('#row > li').forEach((li) => {
      const d = li.querySelector('.dev').getBoundingClientRect(), o = li.getBoundingClientRect(), kind = li.dataset.lead, c = tint[kind], tones = c ? [[c[0], 1, 0], [c[1], .82, .05], [c[2], .24, .19]] : black; let ox = 0, oy = box.top, own = li.querySelector(':scope > svg');
      if (slides) { if (!own) { own = document.createElementNS(NS, 'svg'); own.setAttribute('class', 'lead'); own.setAttribute('aria-hidden', 'true'); li.prepend(own); } own.replaceChildren(); on = own; ox = o.left; oy = o.top; } else { own?.remove(); on = svg; }
      const y = rail + box.top - oy, l = d.left - ox, t = d.top - oy, b = d.bottom - oy, mid = l + d.width / 2; let x = mid;
      if (li.dataset.from === 'side') { x = l + d.width * .889 + lw * 1.7; cable([[l + d.width * .87, t + d.height * .8], [x, t + d.height * .8], [x, y]], 18, lw, tones); }
      else if (kind === 'cord') { x = q('.next img').getBoundingClientRect().left - ox + q('.next img').getBoundingClientRect().width * .85; cable([[x, b - 3], [x, y]], 0, lw, tones); }
      else { cable([[x, b], [x, y]], 0, lw, tones); block(x, b + 13, lw * 2.3, 22, 4, c[0], c[1]); }
      block(x, y, w * 2.3, w * 1.5, Math.max(2, w * .16), '#141310', '#2b2a26'); el('rect', { x: x - w * .48, y: y - w * .085, width: w * .95, height: w * .17, rx: w * .085, fill: '#FFF6B8' });
    }); on = svg;
  }
  draw(); addEventListener('load', draw); document.fonts?.ready.then(draw); new ResizeObserver(draw).observe(document.querySelector('main'));
})();
