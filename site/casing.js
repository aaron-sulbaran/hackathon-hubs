// Loads a look and puts it on. A look is a folder: look.json, wrap.svg, type.css (see looks/GUIDE.md). The event's name is not in it.
import { SAMPLES } from './events.js';
import { settle, advice, contrast, lum } from './looks/rules.js';
const HOME = new URL('./looks/', import.meta.url), seen = {};
const text = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u} answered ${r.status}`); return r.text(); };
export const listCasings = async () => JSON.parse(await text(new URL('looks.json', HOME)));
const picture = (u) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = u; });

export function loadCasing(id) {
  return (seen[id] ??= (async () => {
    const at = (f) => new URL(`${id}/${f}`, HOME).href, j = JSON.parse(await text(at('look.json'))), { colors, say } = settle(j.colors);
    [...say, ...advice(colors)].forEach((s) => console.warn(`Look "${id}": ${s}.`));
    const family = 'Casing ' + id; let font = (s) => `800 ${s}px Archivo`, fit = 1;
    try {
      const css = await text(at('type.css')), st = document.createElement('style'); st.textContent = css.replace(/font-family:\s*[^;]+;/, `font-family: "${family}";`); document.head.append(st);
      await document.fonts.load(`400 40px "${family}"`); font = (s) => `400 ${s}px "${family}"`;
      const c = document.createElement('canvas').getContext('2d'); c.font = font(100); fit = 70 / (c.measureText('0').actualBoundingBoxAscent || 70);
    } catch (e) { console.warn(`Look "${id}": its typeface did not load, so Archivo is used. ${e.message}`); }
    const drawn = await text(at('wrap.svg')).catch(() => ''), wrap = /<(path|rect|circle|ellipse|polygon|polyline|line|use)\b/.test(drawn) ? await picture(at('wrap.svg')) : null; return { id, event: SAMPLES[id]?.event ?? 'Your event', typeface: j.typeface, label: SAMPLES[id]?.theme ?? id, colors, family, font, fit, wrap, wrapUrl: wrap ? at('wrap.svg') : null };
  })());
}

// Every other color a page needs is mixed from the six, so a casing never has to name them.
export function putOn(casing, el = document.documentElement) {
  const { colors: c } = casing, on = contrast('#141412', c.ground) >= contrast('#FBF6EA', c.ground) ? '#141412' : '#FBF6EA', set = (k, v) => el.style.setProperty('--' + k, v), mix = (a, b, k) => `color-mix(in oklab, ${a} ${k}%, ${b})`;
  set('ground', c.ground); set('on-ground', on); set('rubber', c.hubGround); set('paper', c.ink); set('live', c.live); set('body', c.body); set('foot', c.base); set('body-line', mix(lum(c.body) > 0.18 ? '#000000' : '#ffffff', c.body, 30));
  set('raise', mix(c.ink, c.hubGround, 7)); set('line', mix(c.ink, c.hubGround, 18)); set('quiet', mix(c.ink, c.hubGround, 74)); set('field-line', mix(c.ink, c.hubGround, 50)); set('field', mix('#000000', c.hubGround, 26)); set('key', mix('#000000', c.hubGround, 36)); set('unlit', mix(c.ink, c.hubGround, 22));
  set('live-side', mix(c.live, '#000000', 72)); set('live-core', mix(c.live, '#ffffff', 45)); set('live-glow', mix(c.live, 'transparent', 55));
  set('face', `"${casing.family}"`); set('fit', casing.fit.toFixed(3)); set('wrap', casing.wrapUrl ? `url("${casing.wrapUrl}")` : 'none'); el.dataset.wrap = casing.wrapUrl ? 'yes' : 'no'; el.dataset.casing = casing.id;
}
export { lum };
