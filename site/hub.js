// The hub's own behavior: four moments of the same page, the clock, the questions, notes and replies. All of it stays here.
import { casing, sample, usual, person as someone } from './dress.js';
import { listOf } from './events.js';
import { STAGES, stageAt } from './stages.js';
import { message } from './message.js';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)], calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const MOMENTS = ['empty', 'connecting', 'blocked', 'submitted'], moment = MOMENTS.find((m) => location.hash.slice(1).split('&')[0] === m) || 'blocked';
addEventListener('hashchange', () => { if (MOMENTS.includes(location.hash.slice(1).split('&')[0])) location.reload(); });
$$('.foot a').forEach((a) => { if (a.getAttribute('href').startsWith('#' + moment)) a.setAttribute('aria-current', 'page'); });

// ---------- the parts, written the same way in every moment ----------
const TEAM = Object.fromEntries(sample.team.map((p) => [p.name, p])), names = Object.keys(TEAM), you = names[0], second = names[1], count = names.length;
const safe = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const person = (p, i) => `<li data-state="${p.state.startsWith('Blocked') ? 'blocked' : 'working'}" data-who="${p.name}"><details><summary><span class="name">${p.name} <span class="state">${p.state}</span></span> <span class="task">${safe(p.task)}</span> <span class="pair"><span class="code">${p.branch}</span><span class="code">${p.file}</span></span><span class="outlet" style="--i:${i % 3}"><i></i></span></summary><div class="more"><p>${p.role}, on ${p.tool}.</p>${p.last ? `<p class="meta">Last post, ${p.at}: “${safe(p.last)}”</p>` : ''}<form class="note" data-note="${p.name}’s agent"><label for="note${i}">Note for ${p.name}’s agent</label><input class="field" id="note${i}" autocomplete="off"><button class="press">Send</button></form></div></details></li>`;
const said = ([at, by, text], i) => `<li><details><summary><span class="at">${at}</span><span><span class="by">${by}</span><br>${safe(text)}</span></summary><div class="more"><form class="note" data-note="${by}"><label for="reply${i}">Reply to ${by}</label><input class="field" id="reply${i}" autocomplete="off"><button class="press">Send</button></form></div></details></li>`;
const post = (at, by, text) => { const li = document.createElement('li'); li.innerHTML = '<div class="flat"><span class="at"></span><span><span class="by"></span><br><span class="tx"></span></span></div>'; $('.at', li).textContent = at; $('.by', li).textContent = by; $('.tx', li).textContent = text; return li; };
const word = (name, w) => { const li = $(`[data-who="${name}"]`); $('.state', li).textContent = w; return li; };
const clockText = (parts) => { $('#left').innerHTML = parts.map((p) => (/^[\d:]+$/.test(p) ? [...p].map((d) => `<i>${d}</i>`).join('') : `<em>${p}</em>`)).join(''); };
const run = (w, a, b) => { $('.groove').style.setProperty('--w', w); $('.run').innerHTML = `<span>${a}</span>${b ? `<span><b>${b}</b></span>` : ''}`; };
const row = (at, title, more, now) => `<li${now ? ' class="now"' : ''}><details><summary><span class="at">${at}</span><b>${title}</b></summary><div class="more"><p>${more}</p></div></details></li>`;
const needs = (n) => $$('[data-count]').forEach((c) => { c.textContent = n; c.classList.toggle('none', !n); });

// another team's event: the same parts, filled from events.js
if (!usual) {
  const b = sample.blocked, q = sample.question, m = sample.left; $('#team').innerHTML = sample.team.map(person).join(''); $('#feed').innerHTML = sample.posts.map(said).join('');
  $('#left').innerHTML = [Math.floor(m / 60), 'h', m % 60, 'min'].map((x) => (typeof x === 'number' ? [...String(x)].map((d) => `<i>${d}</i>`).join('') : `<em>${x}</em>`)).join(''); $('#left').setAttribute('aria-label', `${Math.floor(m / 60)} hours ${m % 60} minutes`); run((m / sample.total * 100).toFixed(1) + '%', `Started ${sample.started}`, `Submissions close ${sample.closes}`);
  $('[data-need="project"] .q').innerHTML = `${safe(b.text)}<small>${b.at}</small>`; $('[data-done]').textContent = b.button; $('[data-need="present"] .q').innerHTML = `${safe(q.text)}<small>${q.by}</small>`; $('[data-need="present"] .acts').innerHTML = q.answers.map((x) => `<button class="choice" data-pick="${x}">${x}</button>`).join('');
  $('#schedule .rows').innerHTML = sample.schedule.map(([a, t, d], i) => row(a, t, d || `<span id="presenter">${sample.open} It’s in <a href="#needs">Needs you</a>.</span>`, i === 0)).join(''); $('#handbook .rows').innerHTML = sample.book.map(([t, d]) => `<li><details><summary>${t}</summary><div class="more"><p>${d}</p></div></details></li>`).join(''); $('#when-where').textContent = `Sample team and event. ${sample.now.blocked} at ${sample.place}.`;
}

function before(minutes) {
  $('#h-time').textContent = 'Before it starts'; $('#h-time').className = 'sr'; clockText([String(minutes), 'min until hacking starts']); $('#left').setAttribute('aria-label', `${minutes} minutes until hacking starts`); $('.clock').classList.add('long');
  run('100%', `Starts ${sample.started}.`, `Submissions close ${sample.closes}.`); needs(1);
  $('#list').innerHTML = '<li class="need"><span class="switch needs" aria-hidden="true"></span><p class="q">Connect your coding agent to the hub.<small>One paste, about five minutes.</small></p><div class="acts"><a class="press" href="connect.html#' + you.toLowerCase() + (casing.id === 'as-it-comes' ? '' : '&casing=' + encodeURIComponent(casing.id)) + '">Connect my agent</a></div></li>';
  $('#team').classList.add('bare'); for (const { name, role } of sample.team) { const li = word(name, 'Not connected'); li.dataset.state = 'none'; $('.task', li).textContent = role; $('.pair', li).remove(); $('.more', li).innerHTML = `<p>Nothing from ${name} yet. The first post appears when ${name}’s agent connects.</p>`; }
  $('#feed').innerHTML = '<li><div class="flat none">No posts yet. The first one appears when someone connects.</div></li>';
  $('#schedule .rows').innerHTML = sample.before.map((l, i) => row(...l, i === 0)).join(''); $('#schedule').classList.add('days'); $('.grid').classList.add('early');
  const act = document.createElement('div'); act.className = 'team-act'; act.innerHTML = '<button class="press" type="button">Copy the message for your team</button><p class="said" role="status"></p>'; $('#team').after(act);
  const slug = casing.event.toLowerCase().replace(/[^a-z0-9]+/g, '-'), line = message({ event: casing.event, slug, repo: `${you.toLowerCase()}-example/${slug}-hub` });
  $('button', act).addEventListener('click', async () => { const say = $('.said', act); try { await navigator.clipboard.writeText(line); say.textContent = 'Copied. Paste it in your team’s chat.'; } catch { say.textContent = line; } });
  $('#when-where').textContent = `Sample team and event. ${sample.now[moment]} at ${sample.place}.`;
}
function submitted() {
  const d = sample.done, mins = (t) => { const [, h, m, half] = t.match(/(\d+):(\d+) (AM|PM|noon)/); return (h % 12 + (half === 'AM' ? 0 : 12)) * 60 + +m; }, left = `${mins(sample.closes) - mins(sample.now.submitted)} minutes`, at = d.at.join(' ');
  $('#h-time').textContent = 'Submitted at'; clockText(d.at); $('#left').removeAttribute('role'); $('#left').setAttribute('aria-label', at); needs(0);
  // Anyone with the link can set the mark, so it never hides the deadline, who set it, or the way back.
  run('.9%', `Marked by ${you}, from the board. <button class="plain" type="button" data-unsubmit>Take it back</button>`, `Submissions close in ${left}`);
  $('#list').innerHTML = `<li class="need"><span class="switch on" aria-hidden="true"></span><p class="q">Nothing needs you.<small>Next: ${d.next}</small></p><div class="acts"><a class="press" href="judge.html${casing.id === 'as-it-comes' ? '' : '#casing=' + encodeURIComponent(casing.id)}">Write a judge note</a></div></li>`;
  for (const name of names) word(name, 'Done').dataset.state = 'done';
  $('#feed').replaceChildren(...d.posts.map((p) => post(...p))); $('#schedule .rows').innerHTML = d.later.map((l, i) => row(...l, i === d.later.length - 1)).join(''); $('#when-where').textContent = `Sample team and event. ${sample.now.submitted} at ${sample.place}.`;
  $('[data-unsubmit]').addEventListener('click', () => {
    $('#h-time').textContent = 'Time left to submit'; clockText(left.replace('minutes', 'min').split(' ')); $('#left').setAttribute('role', 'timer'); $('#left').setAttribute('aria-label', left); needs(1);
    run('.9%', `Started ${sample.started}`, `Submissions close ${sample.closes}`);
    $('#list').innerHTML = '<li class="need"><span class="switch needs" aria-hidden="true"></span><p class="q">Is the project submitted?<small>Press it once the form says it was received.</small></p><div class="acts"><button class="press" type="button" data-submit>Mark as submitted</button></div></li>';
    for (const name of names) word(name, 'Working, 4 min').dataset.state = 'working';
    $('#feed').prepend(post(at, you, 'Took back the submitted mark.')); stage(STAGES.last); $('[data-submit]').addEventListener('click', () => { submitted(); stage(STAGES.submitted); $('[data-unsubmit]').focus(); }); $('[data-submit]').focus();
  });
}
if (moment === 'empty') before(48); if (moment === 'connecting') before(41); if (moment === 'submitted') submitted();
function stage([line, why, more]) { const d = $('#stage-row'); $('b', d).textContent = line; $('span', d).textContent = why; $('ul', d).innerHTML = more.map((m) => `<li>${m}</li>`).join(''); }
stage(STAGES[(location.hash.match(/stage=(\w+)/) || [])[1]] || STAGES[moment === 'submitted' ? 'submitted' : moment === 'blocked' ? stageAt(sample.left, sample.total) : 'before']);
document.documentElement.classList.add('set');

// ---------- numerals shrink to their column, whatever typeface a casing brings ----------
function fitClock() { const l = $('#left'), room = $('.clock').clientWidth - parseFloat(getComputedStyle($('.clock')).paddingLeft) * (innerWidth <= 760 ? 2 : 1); l.style.removeProperty('--d'); if (innerWidth > 760) return; const need = l.scrollWidth; if (need > room) l.style.setProperty('--d', Math.floor(72 * room / need) + 'px'); }
fitClock(); addEventListener('resize', fitClock); document.fonts.ready.then(fitClock);

// ---------- time left: starts at 6 h 46 min and really counts ----------
if (moment === 'blocked') {
  const end = Date.now() + sample.left * 60000, left = $('#left');
  setInterval(() => {
    const min = Math.max(0, Math.ceil((end - Date.now()) / 60000 - 0.001)), d = [...String(Math.floor(min / 60)), ...String(min % 60)].map(Number);
    if ($$('i', left).length !== d.length) { clockText([String(Math.floor(min / 60)), 'h', String(min % 60), 'min']); return; }
    $$('i', left).forEach((el, i) => { if (+el.textContent === d[i]) return; el.classList.add('press-in'); setTimeout(() => { el.textContent = d[i]; }, 100); setTimeout(() => el.classList.remove('press-in'), 240); });
    left.setAttribute('aria-label', `${Math.floor(min / 60)} hours ${min % 60} minutes`); $('.groove').style.setProperty('--w', (min / sample.total * 100).toFixed(1) + '%');
  }, 1000);
}

// ---------- the strip beside the list, live ----------
let strip = null; const show = (name, state) => { const li = $(`[data-who="${name}"]`); li.dataset.state = state; strip?.show(names.indexOf(name), state); };
// hub.html#blocked&flat shows the page as a browser without 3D gets it, in any look
const plainStrip = async () => { const { drawFlat } = await import('./strip-flat.js'); drawFlat($('#team'), (n) => TEAM[n].color); };
const ready = (async () => { try { if (/&flat/.test(location.hash) || !document.createElement('canvas').getContext('webgl2')) return plainStrip(); const { HubStrip } = await import('./hub-strip.js'); strip = new HubStrip($('#team'), casing, { reduced: calm }); if (casing.id !== 'as-it-comes') { const { switchArt } = await import('./switch-art.js'); document.documentElement.style.setProperty('--switch', `url(${await switchArt(casing)})`); } } catch (e) { console.warn('The strip is drawn flat: ' + e.message); await plainStrip(); } })();

// ---------- the first teammate connecting ----------
if (moment === 'connecting') {
  const one = someone?.name ?? second, spot = names.indexOf(one), tally = $('#tally'), at = sample.now.connecting.replace(/^\w+ /, ''), feed = $('#feed').innerHTML, asked = $('#list').innerHTML; tally.hidden = false; let timer;
  const start = () => { clearTimeout(timer); $('#feed').innerHTML = feed; if (one === you) { needs(1); $('#list').innerHTML = asked; } const li = word(one, 'Not connected'); if (li.dataset.state !== 'none') show(one, 'none'); tally.innerHTML = `<span>0 of ${count} connected.</span>`; };
  const arrive = () => { $('#feed').replaceChildren(post(at, `${one}’s agent`, `Connected, on ${TEAM[one].tool}.`)); $('#feed li').classList.add('new'); if (one === you) { needs(0); $('#list').innerHTML = `<li class="need"><span class="switch on" aria-hidden="true"></span><p class="q">Your agent is connected.<small>Send the same line to ${listOf(names.slice(1))}.</small></p></li>`; } show(one, 'working'); setTimeout(() => { word(one, 'Connected').querySelector('.more').innerHTML = `<p>Connected at ${at}, on ${TEAM[one].tool}.</p>`; tally.innerHTML = `<span><b>${one} is connected.</b> 1 of ${count} connected.</span><button class="plain" type="button">Play it again</button>`; $('button', tally).addEventListener('click', () => { start(); timer = setTimeout(arrive, 1300); }); }, calm ? 0 : 820); };
  let already = calm; try { already ||= sessionStorage.getItem('just-connected') === '1'; sessionStorage.removeItem('just-connected'); } catch {} start(); if (already) { const li = $(`[data-who="${one}"]`); li.dataset.state = 'working'; ready.then(() => { strip?.show(spot, 'working', true); strip?.s.wake(); }); arrive(); } else ready.then(() => { timer = setTimeout(arrive, 1700); });
}

// ---------- needs you ----------
const waiting = new Set(['project', 'present']), kept = {};
function settle(id, text, undoText, after, undo) {
  const li = $(`[data-need="${id}"]`), sw = $('.switch', li), acts = $('.acts', li); kept[id] ??= acts.innerHTML;
  sw.classList.remove('needs'); sw.classList.add('on', 'flip'); waiting.delete(id); needs(waiting.size); after?.();
  acts.innerHTML = '<div class="receipt" role="status"><p></p><button class="plain"></button></div>'; $('p', acts).textContent = text; const b = $('button', acts); b.textContent = undoText;
  b.addEventListener('click', () => { sw.classList.remove('on', 'flip'); sw.classList.add('needs'); acts.innerHTML = kept[id]; waiting.add(id); needs(waiting.size); undo?.(); $('button', acts).focus(); }); b.focus({ preventScroll: true });
}
let added; const stuck = sample.blocked.who;
$('#list').addEventListener('click', (e) => {
  const done = e.target.closest('[data-done]'), pick = e.target.closest('[data-pick]');
  if (done) settle('project', sample.blocked.receipt, 'Undo',
    () => { word(stuck, 'Working, just now'); $(`[data-who="${stuck}"] .outlet i`).classList.add('flip'); show(stuck, 'working'); added = post(sample.now.blocked.replace(/^\w+ /, ''), you, sample.blocked.post); $('#feed').prepend(added); },
    () => { word(stuck, TEAM[stuck].state); $(`[data-who="${stuck}"] .outlet i`).classList.remove('flip'); show(stuck, 'blocked'); added?.remove(); });
  if (pick) { const who = pick.dataset.pick, was = $('#presenter').innerHTML; pick.setAttribute('aria-pressed', 'true'); setTimeout(() => settle('present', sample.answer(who), 'Change', () => { $('#presenter').textContent = sample.settled(who); }, () => { $('#presenter').innerHTML = was; }), 160); }
});

// ---------- on a wide screen the handbook lies open ----------
if (matchMedia('(min-width: 981px)').matches) $$('.book details').forEach((d) => { d.open = true; });

// ---------- notes and replies ----------
document.addEventListener('submit', (e) => {
  const f = e.target.closest('[data-note]'); if (!f) return; e.preventDefault(); const i = $('input', f), text = i.value.trim(); if (!text) { i.focus(); return; }
  let p = f.nextElementSibling; if (!p) { p = document.createElement('p'); p.className = 'said'; p.setAttribute('role', 'status'); f.after(p); } p.textContent = `Sent to ${f.dataset.note}: “${text}”`; i.value = '';
});

// give the drawing back when the page goes, so a page that shows several hubs never runs out
addEventListener('pagehide', (e) => { if (!e.persisted) strip?.s.studio.r.forceContextLoss(); });
