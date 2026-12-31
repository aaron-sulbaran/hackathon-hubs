// The rules for a look, shared by the pages (casing.js) and the checker (check.mjs). No imports.
export const NAMES = ['ground', 'body', 'ink', 'live', 'base', 'hubGround'];
export const FALLBACK = { ground: '#FFE600', body: '#FFFCF4', ink: '#F1EEE4', live: '#FFE600', base: '#23221F', hubGround: '#1F1F1D' };
export const PEOPLE = { 'Ada, pink': '#FF5CA6', 'Grace, sky blue': '#00A3E8', 'Linus, green': '#0FA958' };
const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
export const lum = (hex) => { const [r, g, b] = rgb(hex).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const x = lum(a) + 0.05, y = lum(b) + 0.05; return x > y ? x / y : y / x; };
// How well words read on a color, 0 to about 108. The WCAG ratio overrates dark words on a mid-bright color such as red, this one (APCA) does not.
const screen = (hex) => { const [r, g, b] = rgb(hex).map((v) => v ** 2.4), y = 0.2126 * r + 0.7152 * g + 0.0722 * b; return y > 0.022 ? y : y + (0.022 - y) ** 1.414; };
export const legible = (words, behind) => { const t = screen(words), b = screen(behind); return 100 * 1.14 * Math.max(0, b > t ? b ** 0.56 - t ** 0.57 : t ** 0.62 - b ** 0.65); };
// The most readable of a look's three word colors on whatever is drawn behind them. When two are about as good, the higher WCAG ratio wins.
export const bestOn = (colors, behind) => { const all = [colors.ink, colors.hubGround, colors.base].sort((a, b) => legible(b, behind) - legible(a, behind)), top = legible(all[0], behind); return all.filter((c) => legible(c, behind) > top - 8).sort((a, b) => contrast(b, behind) - contrast(a, behind))[0]; };
const lab = (hex) => { const [r, g, b] = rgb(hex).map(lin), f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116), x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(lum(hex)), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883); return [116 * y - 16, 500 * (x - y), 200 * (y - z)]; };
export const apart = (a, b) => { const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

// Returns colors that are safe to use, and says what it had to change and why.
export function settle(given = {}) {
  const c = {}, say = [];
  for (const n of NAMES) { if (/^#[0-9a-f]{6}$/i.test(given[n] || '')) c[n] = given[n]; else { c[n] = FALLBACK[n]; say.push(`${n} is missing or is not a six-digit color like #1F1F1D, so ${FALLBACK[n]} is used`); } }
  if (lum(c.hubGround) > 0.06) { say.push(`hubGround ${c.hubGround} is too bright to read at 2 AM, so ${FALLBACK.hubGround} is used. Pick a darker one`); c.hubGround = FALLBACK.hubGround; }
  for (const n of ['ink', 'live']) { const r = contrast(c[n], c.hubGround); if (r < 4.5) { const back = contrast(FALLBACK[n], c.hubGround) >= 4.5 ? FALLBACK[n] : '#FFFFFF'; say.push(`${n} ${c[n]} on hubGround ${c.hubGround} is ${r.toFixed(1)} to 1 and needs 4.5, so ${back} is used`); c[n] = back; } }
  return { colors: c, say };
}
// Things worth a look that the code does not change for you.
export function advice(c) {
  const say = [];
  for (const [who, hex] of Object.entries(PEOPLE)) if (apart(hex, c.ground) < 32) say.push(`ground ${c.ground} is close to the cable of ${who}. The cable will be hard to see`);
  if (apart(c.body, c.ground) < 22) say.push('body and ground are close. The strip will not stand out from the page');
  if (apart(c.body, c.hubGround) < 22) say.push('body and hubGround are close. Without 3D the strip will hardly show in the hub');
  if (apart(c.live, '#FF9330') < 28) say.push('live is close to the orange that means "needs you". Pick another color for live');
  return say;
}
