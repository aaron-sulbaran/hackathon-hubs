// The hub knows two things here: she copied the line, and her agent posted. Those are the only two things that move.
import { casing, sample, usual, person } from './dress.js';
import { listOf } from './events.js';
import { connectScene } from './connect-scene.js';
import { agentLine, message } from './message.js';
const $ = (s) => document.querySelector(s), calm = matchMedia('(prefers-reduced-motion: reduce)').matches, narrow = matchMedia('(max-width: 760px)'), shape = () => (narrow.matches ? 'tall' : 'wide');
const host = sample.team[0], guest = person ?? sample.team[1], first = guest === host, rest = sample.team.filter((p) => p !== guest), line = $('#line'); // the first one in sends the line to the others, everyone after that is asked by the first
const hello = `Hi ${guest.name}. Connect your agent.`, at = sample.now.connecting.replace(/^\w+ /, '');
const slug = (usual ? 'Causeway Hacks' : casing.event).toLowerCase().replace(/[^a-z0-9]+/g, '-'), hub = { event: usual ? 'Causeway Hacks' : casing.event, slug, repo: `${host.name.toLowerCase()}-example/${slug}-hub` };
line.textContent = agentLine({ ...hub, id: guest.name.toLowerCase() });
if (!usual) { $('.who-us small').textContent = `${sample.product}, team hub`; }
$('#title').textContent = hello; $('.done-step .big').textContent = first ? `${listOf(rest.map((p) => p.name))} ${rest.length > 1 ? 'are' : 'is'} next.` : `${host.name} can see it too.`; $('.slip span').textContent = at; $('.slip p').innerHTML = `<b>${guest.name}’s agent</b>Connected, on ${guest.tool}.`; $('#more').hidden = !first; if (person) $('#open').href += `&who=${guest.name.toLowerCase()}`;
let step = 'start', scene = null, timer = 0; const stage = $('#stage'), pic = $('#stage picture');
const still = (s) => { const f = (guest.name === 'Ada' ? 'ada-' : '') + (s === 'waiting' ? 'standing' : s), i = $('#stage img'); $('#stage source').srcset = `art/connect-tall-${f}.webp`; i.className = s; i.src = `art/connect-wide-${f}.webp`; };
function go(s) {
  if (s === step) return; step = s; document.body.dataset.step = s; $('#title').textContent = s === 'connected' ? 'You’re connected.' : hello; if (!scene) still(s);
  if (s === 'connected') { try { sessionStorage.setItem('just-connected', '1'); } catch {} }
}

// ---------- sound: a short knock and a tick, made here, only after a press, never when switched off ----------
let ear = null, loud = true; const wakeEar = () => { if (loud && !ear) { try { ear = new AudioContext(); } catch {} } ear?.resume?.(); };
const burst = (at, sec, freq, q, gain) => { const n = ear.createBuffer(1, Math.ceil(ear.sampleRate * sec), ear.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / d.length * 7); const s = ear.createBufferSource(), f = ear.createBiquadFilter(), g = ear.createGain(); s.buffer = n; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; g.gain.value = gain; s.connect(f).connect(g).connect(ear.destination); s.start(at); };
const knock = (at, freq, sec, gain) => { const o = ear.createOscillator(), g = ear.createGain(); o.frequency.setValueAtTime(freq, at); o.frequency.exponentialRampToValueAtTime(freq * 0.55, at + sec); g.gain.setValueAtTime(gain, at); g.gain.exponentialRampToValueAtTime(0.0008, at + sec); o.connect(g).connect(ear.destination); o.start(at); o.stop(at + sec); };
const seatSound = () => { if (!loud || !ear) return; const t = ear.currentTime; burst(t, 0.028, 1700, 0.8, 0.5); knock(t, 176, 0.075, 0.42); burst(t + 0.012, 0.02, 3600, 1.4, 0.16); }, tickSound = () => { if (!loud || !ear) return; const t = ear.currentTime; burst(t, 0.012, 4200, 2.2, 0.42); knock(t, 520, 0.022, 0.1); };
$('#sound').addEventListener('click', (e) => { loud = !loud; e.currentTarget.textContent = loud ? 'Sound: on' : 'Sound: off'; if (loud) wakeEar(); });

// ---------- the scene ----------
function start() {
  if (/&flat/.test(location.hash) || !document.createElement('canvas').getContext('webgl2')) { import('./strip-flat.js').then((m) => { m.drawConnect(stage, guest.name, guest.color); stage.classList.add('live'); }); return; }
  const kind = shape(), c = $('#stage canvas');
  scene = connectScene(c, kind, casing, { reduced: calm, people: [guest, ...rest].map((p) => [p.name, p.color]), onReady: () => stage.classList.add('live'), onSeat: seatSound, onLight: () => { tickSound(); setTimeout(() => go('connected'), calm ? 0 : 90); },
    onChange: (_, lit, p) => { if (lit && step !== 'connected') { clearTimeout(timer); seatSound(); tickSound(); go('connected'); } else if (!lit && p.socket === null && step === 'connected') { clearTimeout(timer); go('start'); } } });
  scene.onHold = () => { wakeEar(); clearTimeout(timer); }; scene.kind = kind; scene.listen(); if (step === 'waiting') scene.standing(); if (step === 'connected') scene.connected(); scene.wake();
  // a press on the plug is the same as pressing Copy: it plays what happens next
  scene.toggle = () => { if (step === 'connected') { scene.out(); go('start'); } else if (step === 'start') copy(); };
  c.addEventListener('webglcontextlost', (e) => { e.preventDefault(); stage.classList.remove('live'); scene = null; still(step); });
}
document.fonts.load('800 40px Archivo').then(start).catch((e) => console.warn('The scene stays a still picture: ' + e.message));
narrow.addEventListener('change', () => { if (!scene) return; const c = document.createElement('canvas'); c.setAttribute('aria-hidden', 'true'); scene.dead = true; scene.studio.r.dispose(); stage.classList.remove('live'); $('#stage canvas').replaceWith(c); scene = null; still(step); start(); });
// on a phone the scene sits in the gap the words leave for it
const seat = () => { const h = $('.hole'); if (narrow.matches) stage.style.top = h.offsetTop + h.offsetParent.offsetTop + 'px'; else stage.style.removeProperty('top'); }; seat(); addEventListener('resize', seat); document.fonts.ready.then(seat);

// ---------- copy, wait, home ----------
async function copy() {
  wakeEar(); let ok = true; try { await navigator.clipboard.writeText(line.textContent); } catch { ok = false; }
  if (step === 'start') { go('waiting'); scene?.ready(); timer = setTimeout(() => { if (scene) { scene.p ??= scene.plugs[0]; if (scene.plugs[0].socket === null && !scene.held) scene.home0(); } else { go('connected'); } }, calm ? 1200 : 3600); }
  $('#paste').textContent = ok ? 'Copied. Paste it into Claude Code, Cursor, Codex, or any agent that runs commands.' : 'This page couldn’t reach your clipboard. Select the line and copy it by hand: ' + line.textContent;
}
$('#copy').addEventListener('click', copy); $('#again').addEventListener('click', copy);
$('#more').addEventListener('click', async (e) => { const b = e.currentTarget; try { await navigator.clipboard.writeText(message(hub)); b.textContent = 'Copied. Paste it in your team’s chat.'; } catch { b.textContent = 'This page couldn’t reach your clipboard.'; } setTimeout(() => { b.textContent = 'Copy the message for your team'; }, 4000); });
