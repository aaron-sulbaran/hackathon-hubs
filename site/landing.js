// The two strips you can touch, the board that listens to them, and the plug at the end.
import { PowerStrip } from './strip.js';
import { HERO, HERO_TEAM, BESIDE, EVENTS, team } from './scenes.js';
import { loadCasing } from './casing.js';
const SHOW_NAMES = false, FROM = {}; // the file that names real events stays out of this repo, and its switch is off

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches, narrow = matchMedia('(max-width: 760px)');
const shape = () => (narrow.matches ? 'tall' : 'wide');
// on a phone these stand side by side and would only load once they slide in, so they are fetched as soon as the page is up
$$('#weekend img[loading]').forEach((i) => { i.loading = 'eager'; });
// on this page every strip stands on the yellow table, whatever it wears
const onYellow = async (id) => { const c = await loadCasing(id); return { ...c, colors: { ...c.colors, ground: '#FFE600' } }; }, plain = await onYellow('as-it-comes');

// ---------- the board beside the strip ----------
const JOBS = { Ada: 'is on Results card on the map', Grace: 'is on Filters on the search page', Linus: 'is on Deploy the demo build' };
function row(name, on, out) {
  const li = $(`#board [data-name="${name}"]`), p = $('p', li); if (li.classList.contains('in') === on && !out) return; li.classList.toggle('in', on);
  p.innerHTML = `<b>${name}</b> ${on ? JOBS[name] : out === 'off' ? 'is switched off' : 'is not connected'}`; $('button', li).textContent = on || out === 'off' ? 'Disconnect' : 'Connect';
}

// ---------- live strips, each started only when it is near ----------
const can = (() => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } })();
function mount(stage, make) {
  let strip = null, kind = null, near = false, lost = 0; const canvas = () => $('canvas', stage);
  const fresh = () => { stage.classList.remove('live'); strip.dead = true; const c = document.createElement('canvas'); c.setAttribute('aria-hidden', 'true'); canvas().replaceWith(c); strip = null; };
  // a browser may take the drawing away when too many pages draw at once: the picture stands in and the strip is built again
  const gone = (e) => { e.preventDefault(); if (!strip || e.target !== canvas()) return; fresh(); lost++; if (near && lost < 5) setTimeout(start, 500); };
  const start = async () => { if (strip || !can) return; try { await document.fonts.load('800 40px Archivo'); if (strip) return; kind = shape(); canvas().addEventListener('webglcontextlost', gone, { once: true }); strip = make(canvas(), kind); strip.onReady = () => stage.classList.add('live'); strip.listen(); strip.wake(); } catch (err) { console.warn(err); strip = null; } };
  new IntersectionObserver(([e]) => { near = e.isIntersecting; if (near) { if (!strip) start(); else { strip.hidden = false; strip.wake(); } } else if (strip) strip.hidden = true; }, { rootMargin: '300px' }).observe(stage);
  new ResizeObserver(() => { if (!strip) return; if (shape() !== kind) { const { r } = strip.studio; fresh(); r.dispose(); r.forceContextLoss(); start(); } else strip.wake(); }).observe(stage);
  return () => strip;
}
const back = (button, get) => { button.addEventListener('click', () => { get()?.home(); button.hidden = true; }); return () => { button.hidden = Math.abs(get().turn - get().view.yaw) < 0.12; }; };

const plugged = { Ada: 0, Grace: 1, Linus: null };
const hero = mount($('#stage'), (canvas, kind) => {
  const s = new PowerStrip(canvas, { view: HERO[kind], casing: plain, name: 'Hackathon Hubs', reduced, plugs: team(kind, HERO_TEAM.map(([n, c, , home]) => [n, c, plugged[n], home ?? { Ada: 0, Grace: 1 }[n]])), onChange: (name, on, p) => { plugged[name] = p.socket; row(name, on, !on && p.socket !== null ? 'off' : 'out'); } });
  s.onTurn = heroBack; return s;
});
const heroBack = back($('#turn-hero'), hero);
$('#board').addEventListener('click', (e) => { const li = e.target.closest('button')?.closest('li'); if (!li) return; const name = li.dataset.name, s = hero(); if (s && !s.dead) s.toggle(name); else { const on = !li.classList.contains('in'); row(name, on, 'out'); } });

// ---------- a new casing, on the strip and in the hub on the phone ----------
let look = 'as-it-comes', worn = plain;
const strip2 = mount($('#stage2'), (canvas, kind) => { const s = new PowerStrip(canvas, { view: BESIDE[kind], casing: worn, reduced, plugs: team(kind, EVENTS[look]) }); s.onTurn = turned2; return s; });
const turned2 = back($('#turn-casing'), strip2), phone = $('#phone'), hubAt = (id) => 'hub.html' + (id === 'as-it-comes' ? '' : `#blocked&casing=${id}`);
// the real hub page, drawn behind the picture and shown when it is ready, so the phone never goes blank
function dial(id, soonest) {
  const f = document.createElement('iframe'), born = performance.now(); f.tabIndex = -1; f.setAttribute('aria-hidden', 'true'); f.src = hubAt(id); phone.append(f); phone.href = hubAt(id);
  f.addEventListener('load', () => setTimeout(() => { if (id !== look) { f.remove(); return; } f.classList.add('up'); setTimeout(() => $$('iframe', phone).forEach((o) => { if (o !== f) o.remove(); }), 220); }, Math.max(380, soonest - (performance.now() - born))));
}
new IntersectionObserver(([e], me) => { if (e.isIntersecting) { me.disconnect(); if (!$('iframe', phone)) dial(look, 0); } }, { rootMargin: '400px' }).observe(phone);
$$('.tile').forEach((b) => b.addEventListener('click', async () => {
  if (b.dataset.casing === look) return; look = b.dataset.casing; $$('.tile').forEach((c) => c.setAttribute('aria-pressed', c === b)); const mine = look, c = await onYellow(look); if (mine !== look) return; worn = c;
  const s = strip2(); if (s && !s.dead) s.dress(c, team(shape(), EVENTS[look])); $('#stage2 source').srcset = `art/casing-${look}-tall.webp`; $('#stage2 img').src = `art/casing-${look}-wide.webp`; dial(look, reduced ? 0 : 620);
}));

// one line for all the themes, or, when the real names may be shown, a line under each
if (SHOW_NAMES) { $('#from').remove(); $('#yours').classList.add('named'); $$('.tile').forEach((b) => { if (!FROM[b.dataset.casing]) return; const s = document.createElement('small'); s.textContent = `Theme from ${FROM[b.dataset.casing]}`; b.after(s); }); }

// ---------- what setup touches: a place, its lines of the plan, and how to undo it ----------
const places = $('#places'), glass = $('.glass'); let places3d = null;
function touch(id) {
  $$('li', places).forEach((li) => $('button', li).setAttribute('aria-pressed', li.dataset.place === id)); $$('#plan li').forEach((li) => li.classList.toggle('on', li.dataset.for === id)); if (id) glass.dataset.on = id; else delete glass.dataset.on; places3d?.show(id);
}
places.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) touch(b.getAttribute('aria-pressed') === 'true' ? null : b.parentElement.dataset.place); });
touch('hub');
if (can) new IntersectionObserver(async ([e], me) => { if (!e.isIntersecting) return; me.disconnect(); try { const { SetupStrip } = await import('./setup-strip.js'); await document.fonts.ready; places3d = new SetupStrip(places, plain, { reduced }); places3d.show($('[aria-pressed="true"]', places)?.parentElement.dataset.place ?? null); } catch (err) { console.warn(err); } }, { rootMargin: '500px' }).observe(places);

// ---------- the plug at the end ----------
$('#plugin').addEventListener('click', (e) => e.currentTarget.classList.add('in'));
$('#copy').addEventListener('click', async () => { const say = $('#copied'), text = $$('#cmd code').map((c) => c.textContent).join('\n'); try { await navigator.clipboard.writeText(text); say.textContent = 'Copied. Paste it in your terminal.'; } catch { const r = document.createRange(); r.selectNodeContents($('#cmd')); getSelection().removeAllRanges(); getSelection().addRange(r); say.textContent = 'Couldn’t copy from here, so it’s selected for you.'; } });

// ---------- the weekend ----------
// the phone starts at the clock and moves down to the next thing on the schedule, once, when it is in view
const hand = $('#scroller'); if (!reduced) { hand.classList.add('wait'); new IntersectionObserver(([e], me) => { if (!e.isIntersecting) return; me.disconnect(); setTimeout(() => { hand.classList.add('go'); hand.classList.remove('wait'); }, 900); }, { threshold: 0.6 }).observe(hand); }
// on a narrow screen the four stand in one row that moves sideways, and their names above it say where you are
const line4 = $('#row'), steps = $$('#jump button'), parts = $$('#row > li'); $('#jump').hidden = false; line4.tabIndex = -1;
const slides = () => getComputedStyle(line4).overflowX === 'auto', settleRow = () => { if (slides()) { line4.tabIndex = 0; line4.setAttribute('role', 'region'); line4.setAttribute('aria-label', 'Before, during, judges and after. Moves sideways.'); } else { line4.removeAttribute('tabindex'); line4.removeAttribute('role'); line4.removeAttribute('aria-label'); } }; settleRow(); addEventListener('resize', settleRow);
steps.forEach((b, i) => b.addEventListener('click', () => line4.scrollTo({ left: parts[i].offsetLeft - parts[0].offsetLeft, behavior: reduced ? 'auto' : 'smooth' })));
line4.addEventListener('scroll', () => { const x = line4.scrollLeft, end = line4.scrollWidth - line4.clientWidth - 4; let k = 0; parts.forEach((p, i) => { if (p.offsetLeft - parts[0].offsetLeft <= x + 90) k = i; }); if (x >= end) k = parts.length - 1; steps.forEach((b, i) => (i === k ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'))); }, { passive: true });
