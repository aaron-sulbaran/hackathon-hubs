// Puts the casing named in the address on this page: hub.html#blocked&casing=air-travel. No name means the default one.
import { loadCasing, putOn } from './casing.js';
import { sampleFor, SAMPLES } from './events.js';
export const named = new Map(location.hash.slice(1).split('&').filter((p) => p.includes('=')).map((p) => p.split('=')));
export const casing = await loadCasing(named.get('casing') || 'as-it-comes').catch((e) => { console.warn(e.message + '. The default casing is used.'); return loadCasing('as-it-comes'); });
export const sample = sampleFor(casing.id), usual = sample === SAMPLES['as-it-comes'];
// connect.html#ada or hub.html#connecting&who=ada: a page for one person on the sample team
const wanted = (named.get('who') || location.hash.slice(1).split('&')[0]).toLowerCase(); export const person = sample.team.find((p) => p.name.toLowerCase() === wanted);
putOn(casing); const event = document.getElementById('event'); if (event) event.textContent = casing.event;
if (!usual) document.querySelectorAll('.hub .who-us small').forEach((e) => { e.textContent = `${sample.product}, as ${sample.team[0].name}`; });
if (casing.id !== 'as-it-comes') { document.title = document.title.replace('Causeway Hacks', casing.event); document.querySelectorAll('a[href]').forEach((a) => { const h = a.getAttribute('href'), m = h.match(/^((?:hub|judge|connect)\.html)?(#(?:empty|connecting|blocked|submitted))?$/); if (m && (m[1] || m[2])) a.setAttribute('href', `${m[1] || ''}${m[2] || '#'}${m[2] ? '&' : ''}casing=${encodeURIComponent(casing.id)}`); }); }
