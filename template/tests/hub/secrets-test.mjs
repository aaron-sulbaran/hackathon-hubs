// A pasted key or token is recognized before a post is written. Run: node --test tests/hub/secrets-test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findSecret } from '../../lib/hub/secrets.mjs';

// Key-shaped strings are built from parts at run time, so this file holds no literal that looks like one.
const MIXED = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const UPPER_DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const DIGITS = '0123456789';
/** A fixed, random-looking run of `length` characters from `alphabet`; `seed` gives a different run. */
function run(length, alphabet = MIXED, seed = 3) {
  return Array.from({ length }, (_, index) => alphabet[(index * 7 + seed) % alphabet.length]).join('');
}
const dashes = '-'.repeat(5);

/** [rule name, key-shaped strings that must be refused] */
const SHAPES = [
  ['GitHub token', ['p', 'o', 'u', 's', 'r'].map((kind, index) => `gh${kind}_${run(36, MIXED, index)}`)],
  ['GitHub token', [`github_${'pat'}_${run(22)}_${run(59, MIXED, 5)}`]],
  ['AWS access key', ['AK', 'AS'].map((start) => `${start}IA${run(16, UPPER_DIGITS)}`)],
  ['Slack token', ['b', 'p', 'a'].map((kind) => `xox${kind}-${run(12, DIGITS)}-${run(13, DIGITS, 1)}-${run(24)}`)],
  ['Anthropic key', [`sk-${'ant'}-api03-${run(40)}`]],
  ['OpenAI key', [`sk-${run(48)}`, `sk-${'proj'}-${run(60)}`]],
  ['Stripe live key', ['sk', 'rk'].map((start) => `${start}_${'live'}_${run(24)}`)],
  ['Google API key', [`AI${'za'}${run(35)}`]],
  ['npm token', [`npm_${run(36)}`]],
  ['private key', ['', 'RSA ', 'EC ', 'OPENSSH '].map((kind) => `${dashes}BEGIN ${kind}PRIVATE ${'KEY'}${dashes}`)],
  ['private key', [`${dashes}BEGIN PGP PRIVATE ${'KEY'} BLOCK${dashes}`]],
];

test('every well-known shape is found, wherever it sits in the text, and the answer names the rule', () => {
  for (const [rule, samples] of SHAPES) {
    for (const sample of samples) {
      const placements = [
        sample,
        `the key is ${sample}`,
        `${sample} is the key`,
        `set TOKEN=${sample} in the env file`,
        `"${sample}"`,
        `first line\nsecond line with ${sample}\nthird line`,
        `(${sample})`,
        `${sample}_old was the one before`,
      ];
      for (const text of placements) {
        const found = findSecret(text);
        assert.ok(found, `${rule} was not found in: ${text.replace(sample, '<the key>')}`);
        assert.deepEqual(found, { rule }, `wrong rule for ${rule}, or more than the rule in the answer`);
      }
    }
  }
});

test('the answer never carries the secret itself', () => {
  for (const [, samples] of SHAPES) {
    for (const sample of samples) {
      const found = findSecret(`here: ${sample}`);
      assert.ok(found);
      assert.ok(!JSON.stringify(found).includes(sample.slice(0, 12)), 'the result repeats the key');
    }
  }
});

test('ordinary posts go through: ids, hashes, links, branch and file names, and words that only start like a key', () => {
  const ordinary = [
    'Parser is done in src/feed.ts on feat/feed, PR https://github.com/sample-team/project/pull/12',
    `commit ${run(40, '0123456789abcdef')} fixes the flaky test`,
    `sha256 ${run(64, '0123456789abcdef')}`,
    `integrity sha512-${run(86)}==`,
    'see 1798713949442-ada-8b5g and t-11q1, q-4q7e, d-9zzz',
    '3f2a1c9e-7b6d-4e5f-8a9b-0c1d2e3f4a5b is the request id',
    'https://sample-hackathon-hub-abc123-tester.vercel.app/board?tab=needs&since=2027-01-16T10%3A00%3A00-05%3A00',
    // Built from parts for the same reason: this repo's own scrub check would take these two for keys.
    `the file ${'sk'}-learn-pipeline-for-feature-extraction-v2.py moved to tools/`,
    `the branch ${'sk'}-learn-pipeline-for-feature-extraction-V2 is merged`,
    `${'sk'}-LearnPipelineForFeatureExtractionVersionTwo has a capital and no digit`,
    `${'sk'}-${run(40, 'abcdefghijklmnopqrstuvwxyz0123456789')} has digits and no capital`,
    'branch task-list-with-a-very-long-descriptive-name-for-the-demo-page',
    'risk-assessment-of-the-new-scoring-model-before-the-final-demo',
    `${'xo'}xo-hugs-and-kisses-from-the-whole-team-see-you-at-the-demo`,
    'npm_config_user_agent and npm_package_json are set by pnpm',
    'ghp is short for GitHub personal, as in ghp_ tokens; never paste one here',
    'I put the key in Vercel as HUB_WRITE_TOKEN (the value is not in the hub)',
    'the docs say a key starts with sk- or AKIA, ours is in the password manager',
    'BEGIN and END of the PRIVATE KEY block go in the secret store, not here',
    run(4000, 'abcdefghij -_.'),
    '',
  ];
  for (const text of ordinary) assert.equal(findSecret(text), null, `refused an ordinary post: ${text.slice(0, 70)}`);
});

test('a word that only starts like a key does not hide a real key after it', () => {
  const lookalikes = [
    ['OpenAI key', `${'sk'}-${'a'.repeat(35)}`, `${'sk'}-${run(48)}`],
    ['Slack token', `${'xo'}xb-hugs-and-kisses-from-us`, `${'xo'}xb-${run(12, DIGITS)}-${run(13, DIGITS, 1)}-${run(24)}`],
  ];
  for (const [rule, lookalike, real] of lookalikes) {
    assert.equal(findSecret(lookalike), null, `${rule}: the lookalike alone is not a key`);
    assert.deepEqual(findSecret(`${lookalike} and then ${real}`), { rule });
    assert.deepEqual(findSecret(`${lookalike}\n${real}`), { rule });
  }
});

test('anything that is not text is simply not a secret', () => {
  for (const value of [undefined, null, 42, {}, [], true]) assert.equal(findSecret(value), null);
});

test('a long post is checked quickly', () => {
  const long = `${'a-'.repeat(1990)}${'sk-'.repeat(3)}`;
  const started = Date.now();
  findSecret(long);
  findSecret(`${run(4000)}`);
  assert.ok(Date.now() - started < 500, 'the check took too long');
});

test('the module stands alone: no imports at all', () => {
  const source = readFileSync(new URL('../../lib/hub/secrets.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /^\s*import\s/m);
  assert.doesNotMatch(source, /\brequire\(/);
});
