// The one line a teammate pastes into their agent, and the one message around it. Run: node --test tests/hub/message-test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { agentLine, message } from '../../lib/hub/message.mjs';

const hub = { event: 'Sample Hackathon', repo: 'ada-gh/sample-hackathon-hub', slug: 'sample-hackathon' };
const LINE_FOR_GRACE = 'Set me up on our hub. I am grace. Clone github.com/ada-gh/sample-hackathon-hub into ~/sample-hackathon/hub and follow its docs/agent-prompt.md.';
const LINE_FOR_ANYONE = 'Set me up on our hub. Clone github.com/ada-gh/sample-hackathon-hub into ~/sample-hackathon/hub and follow its docs/agent-prompt.md.';
const WAY_OUT =
  "If your agent can't find the repo, or it runs in the cloud, open https://github.com/ada-gh/sample-hackathon-hub/blob/main/docs/agent-prompt.md in your browser and paste the whole box into your agent instead.";

test('the line for an agent names the repo and the folder, and says who the person is only when it is for one person', () => {
  assert.equal(agentLine({ ...hub, id: 'grace' }), LINE_FOR_GRACE);
  assert.equal(agentLine(hub), LINE_FOR_ANYONE);
  assert.equal(agentLine({ ...hub, id: '' }), LINE_FOR_ANYONE);
});

test('the message for one person: three steps, their GitHub name, their line, and the way out at the end', () => {
  assert.equal(
    message({ ...hub, id: 'grace', login: 'grace-gh' }),
    [
      'Our hub for Sample Hackathon is up. About five minutes:',
      '',
      '1. Sign in to GitHub as @grace-gh, open https://github.com/ada-gh/sample-hackathon-hub and accept the invite.',
      '2. Paste this line into your coding agent:',
      '',
      LINE_FOR_GRACE,
      '',
      '3. Open the board with the link you get privately, then tap your name.',
      '',
      WAY_OUT,
    ].join('\n'),
  );
});

test('the message for the whole team names nobody, carries the link it was handed, and says the agent asks who you are', () => {
  // Built from parts, so this file holds no literal that looks like a real unlock link.
  const link = ['https://board.example/unlock', 'key=sample'].join('?');
  const forTheTeam = message({ ...hub, link });
  assert.equal(
    forTheTeam,
    [
      'Our hub for Sample Hackathon is up. About five minutes:',
      '',
      '1. Sign in to GitHub, open https://github.com/ada-gh/sample-hackathon-hub and accept the invite.',
      '2. Paste this line into your coding agent:',
      '',
      LINE_FOR_ANYONE,
      '',
      `3. Open the board with this link, then tap your name: ${link}`,
      '',
      'Your agent asks who you are.',
      WAY_OUT,
    ].join('\n'),
  );
  assert.doesNotMatch(forTheTeam, /I am /, 'a line that says who somebody is must never go to the whole team');
});

test('someone who already has access gets no invite step, and the other steps renumber', () => {
  const lines = message({ ...hub, id: 'grace', login: 'grace-gh', invite: false }).split('\n');
  assert.equal(lines[2], '1. Paste this line into your coding agent:');
  assert.equal(lines[6], '2. Open the board with the link you get privately, then tap your name.');
  assert.ok(!lines.some((line) => line.includes('accept the invite')));
});

test('the line stands alone on its own line, so it can be copied by itself, and the way out follows the branch', () => {
  for (const text of [message({ ...hub, id: 'grace', login: 'grace-gh' }), message(hub), message({ ...hub, invite: false })]) {
    const lines = text.split('\n');
    const at = lines.findIndex((line) => line.startsWith('Set me up on our hub.'));
    assert.ok(at > 0, 'the line is there');
    assert.equal(lines[at - 1], '');
    assert.equal(lines[at + 1], '');
  }
  assert.match(message({ ...hub, branch: 'trunk' }), /\/blob\/trunk\/docs\/agent-prompt\.md/);
});

test('the module stands alone: no imports at all', () => {
  const source = readFileSync(new URL('../../lib/hub/message.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /^\s*import\s/m);
  assert.doesNotMatch(source, /\brequire\(/);
});
