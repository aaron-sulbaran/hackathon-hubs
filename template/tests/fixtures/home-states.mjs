// The sample team at six moments of its weekend, for the home page.
// The tests fold these events (tests/web/home.test.ts), and the same events can be written
// to a folder so the board shows that moment:
//
//   node tests/fixtures/home-states.mjs blocked          writes the folder and prints how to open it
//   node tests/fixtures/home-states.mjs blocked --dev    writes it and starts `pnpm dev` on it
//
// Moments: empty, connecting, blocked, last-hours, submitted, closed.
// The team, the dates and the pages come from tests/fixtures/demo-hub; only the events differ.
// Plain Node, built-ins and lib/hub only.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eventRelPath, makeEvent, SETUP_AGENT } from '../../lib/hub/schema.mjs';

const DEMO_HUB = path.join(path.dirname(fileURLToPath(import.meta.url)), 'demo-hub');
export const team = JSON.parse(readFileSync(path.join(DEMO_HUB, 'team.json'), 'utf8'));
export const config = JSON.parse(readFileSync(path.join(DEMO_HUB, 'hub.config.json'), 'utf8'));
export const startMs = Date.parse(config.event.startsAt);
export const deadlineMs = Date.parse(config.event.submitBy);

export const MOMENTS = ['empty', 'connecting', 'blocked', 'last-hours', 'submitted', 'closed'];
const PROJECT_REPO = 'open-late';

/** A time on the event's own clock, which the sample event keeps at five hours behind UTC. */
const at = (day, time) => Date.parse(`2027-01-${day}T${time}:00-05:00`);
const FRI = '15';
const SUN = '17';

function builder() {
  const events = [];
  const post = (ms, by, via, type, title, more = {}) => {
    const made = makeEvent({ by, via, ...(via === 'agent' ? { agent: more.agent ?? 'claude-code' } : {}), type, ref: more.ref, title, text: more.text, data: more.data ?? {}, now: ms });
    if (!made.data) throw new Error(`${type} "${title}": ${made.error}`);
    events.push(made.data);
    return made.data;
  };
  return { events, post };
}

/** What `./hub setup` writes before anyone connects: one onboarding item per person, signed by the owner. */
function setupEvents(post) {
  team.people.forEach((person, index) => {
    post(at(FRI, '18:00') + index * 1000, config.hub.owner, 'agent', 'item.add', 'Connect your coding agent to the hub', { agent: SETUP_AGENT, ref: `t-setup${index}`, data: { owner: person.id, area: 'onboarding', why: 'One paste, about five minutes' } });
  });
}

/** Sunday, 2:14 AM: two people at work, one blocked, one question for the team. */
function buildingEvents(post) {
  post(at('16', '22:00'), 'ada', 'agent', 'item.add', 'Results card on the map', { ref: 't-card', data: { why: 'the demo ends on it' } });
  post(at('16', '22:01'), 'grace', 'agent', 'item.add', 'Filters on the search page', { ref: 't-filt', data: { why: 'judges will search' } });
  post(at('16', '22:02'), 'linus', 'agent', 'item.add', 'Deploy the demo build', { agent: 'cursor', ref: 't-depl', data: { why: 'the demo needs an address' } });
  post(at(SUN, '01:20'), 'grace', 'web', 'note', 'Seed data loaded, 412 stores.');
  post(at(SUN, '01:30'), 'linus', 'agent', 'item.claim', 'Deploy the demo build', { agent: 'cursor', ref: 't-depl' });
  post(at(SUN, '01:41'), 'ada', 'agent', 'note', 'Map pins done. Do not edit components/map.tsx, I have changes coming.', { ref: 't-card' });
  post(at(SUN, '01:43'), 'grace', 'agent', 'item.claim', 'Filters on the search page', { ref: 't-filt' });
  post(at(SUN, '01:48'), 'grace', 'agent', 'question.ask', 'Who presents the demo at the expo?', { ref: 'q-demo', data: { for: 'team' } });
  post(at(SUN, '01:59'), 'grace', 'agent', 'note', 'Search returns the nearest open store first. Filters next.', { ref: 't-filt' });
  post(at(SUN, '02:02'), 'ada', 'agent', 'item.claim', 'Results card on the map', { ref: 't-card' });
  post(at(SUN, '02:04'), 'linus', 'agent', 'pulse', 'pulse', { agent: 'cursor', data: { repo: PROJECT_REPO, branch: 'linus/deploy', files: ['vercel.json'], item: 't-depl' } });
  post(at(SUN, '02:05'), 'linus', 'agent', 'note', 'Build passes. Deploy stops at the project step.', { agent: 'cursor', ref: 't-depl' });
  post(at(SUN, '02:06'), 'linus', 'agent', 'item.block', 'Deploy the demo build', { agent: 'cursor', ref: 't-depl', text: 'Needs the hosting account owner to add the project', data: { needs: 'ada' } });
  post(at(SUN, '02:09'), 'grace', 'agent', 'pulse', 'pulse', { data: { repo: PROJECT_REPO, branch: 'grace/search-filters', files: ['app/page.tsx'], item: 't-filt' } });
  post(at(SUN, '02:10'), 'ada', 'agent', 'pulse', 'pulse', { data: { repo: PROJECT_REPO, branch: 'ada/results-card', files: ['components/results-card.tsx'], item: 't-card' } });
}

/** The same team later on Sunday: the block is gone, the work is in, nobody has posted since 7:02 AM. */
function finishingEvents(post) {
  post(at(SUN, '02:20'), 'ada', 'web', 'item.update', 'Project added to the hosting account.', { ref: 't-depl', data: { lane: 'in_flight' } });
  post(at(SUN, '02:25'), 'ada', 'web', 'question.settle', 'Ada presents', { ref: 'q-demo', data: { answer: 'Ada presents' } });
  post(at(SUN, '02:31'), 'linus', 'agent', 'note', 'Deploy is live.', { agent: 'cursor', ref: 't-depl' });
  post(at(SUN, '06:40'), 'ada', 'agent', 'item.done', 'Results card on the map', { ref: 't-card' });
  post(at(SUN, '06:45'), 'grace', 'agent', 'item.done', 'Filters on the search page', { ref: 't-filt' });
  post(at(SUN, '07:02'), 'linus', 'agent', 'note', 'Backup demo video recorded.', { agent: 'cursor', ref: 't-depl' });
}

/**
 * One moment: the events so far, and the clock.
 * @param {string} name one of MOMENTS
 * @returns {{ name: string, nowMs: number, who: string, events: any[] }}
 */
export function homeMoment(name) {
  const { events, post } = builder();
  setupEvents(post);
  let nowMs;
  if (name === 'empty') {
    nowMs = at(FRI, '19:12');
  } else if (name === 'connecting') {
    post(at(FRI, '19:18'), 'grace', 'agent', 'note', 'Connected, on Claude Code.');
    nowMs = at(FRI, '19:19');
  } else if (name === 'blocked') {
    buildingEvents(post);
    nowMs = at(SUN, '02:14');
  } else if (name === 'last-hours') {
    buildingEvents(post);
    finishingEvents(post);
    nowMs = at(SUN, '08:00');
  } else if (name === 'submitted') {
    buildingEvents(post);
    finishingEvents(post);
    post(at(SUN, '08:41'), 'ada', 'web', 'submission.mark', 'Marked the project as submitted.');
    nowMs = at(SUN, '08:52');
  } else if (name === 'closed') {
    buildingEvents(post);
    finishingEvents(post);
    nowMs = at(SUN, '09:30');
  } else {
    throw new Error(`No moment "${name}". Pick one of: ${MOMENTS.join(', ')}`);
  }
  return { name, nowMs, who: 'ada', events };
}

/** Write the moment as a hub folder the board can read with HUB_LOCAL_DIR. Returns the folder. */
export function writeMoment(name, folder = path.join(tmpdir(), `hub-home-${name}`)) {
  const moment = homeMoment(name);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  for (const part of ['team.json', 'hub.config.json', 'kb', 'docs']) cpSync(path.join(DEMO_HUB, part), path.join(folder, part), { recursive: true });
  for (const event of moment.events) {
    const file = path.join(folder, eventRelPath(event));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(event, null, 2)}\n`);
  }
  return { folder, nowIso: new Date(moment.nowMs).toISOString() };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [name, ...rest] = process.argv.slice(2);
  if (!MOMENTS.includes(name)) {
    console.error(`Usage: node tests/fixtures/home-states.mjs <${MOMENTS.join('|')}> [--dev]`);
    process.exit(2);
  }
  const { folder, nowIso } = writeMoment(name);
  console.log(`Wrote the "${name}" moment to ${folder}`);
  console.log(`Open it: HUB_LOCAL_DIR=${folder} HUB_NOW=${nowIso} pnpm dev`);
  if (rest.includes('--dev')) {
    const started = spawnSync('pnpm', ['dev'], { stdio: 'inherit', env: { ...process.env, HUB_LOCAL_DIR: folder, HUB_NOW: nowIso } });
    process.exit(started.status ?? 1);
  }
}
