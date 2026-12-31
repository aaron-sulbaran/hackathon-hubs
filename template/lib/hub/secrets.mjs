// Recognizes a pasted key or token. The answer names the rule and never repeats any of the text.

const hasDigit = (body) => /[0-9]/.test(body);
// A real key has a long unbroken run of letters and digits; a hyphenated file or branch name does not.
const looksLikeAnOpenAiKey = (body) => hasDigit(body) && /[A-Z]/.test(body) && /[A-Za-z0-9]{20}/.test(body);

// Order matters: an Anthropic key also fits the OpenAI shape, so it comes first.
// Where a rule has `looksRandom`, it judges the first captured group, the part after the prefix.
const RULES = [
  { rule: 'GitHub token', pattern: /\bgh[pousr]_[A-Za-z0-9]{30,}/g },
  { rule: 'GitHub token', pattern: /\bgithub_pat_[A-Za-z0-9_]{22,}/g },
  { rule: 'AWS access key', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}(?![0-9A-Z])/g },
  { rule: 'Slack token', pattern: /\bxox[abeoprs]-([A-Za-z0-9-]{10,})/g, looksRandom: hasDigit },
  { rule: 'Anthropic key', pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { rule: 'OpenAI key', pattern: /\bsk-(?:proj-)?([A-Za-z0-9_-]{32,})/g, looksRandom: looksLikeAnOpenAiKey },
  { rule: 'Stripe live key', pattern: /\b[rs]k_live_[A-Za-z0-9]{16,}/g },
  { rule: 'Google API key', pattern: /\bAIza[0-9A-Za-z_-]{35}/g },
  { rule: 'npm token', pattern: /\bnpm_[A-Za-z0-9]{36}(?![A-Za-z0-9])/g },
  { rule: 'private key', pattern: /-----BEGIN (?:[A-Z0-9]{1,20} ){0,4}PRIVATE KEY(?: BLOCK)?-----/g },
];

export function findSecret(text) {
  if (typeof text !== 'string') return null;
  for (const { rule, pattern, looksRandom } of RULES) {
    for (const match of text.matchAll(pattern)) {
      if (!looksRandom || looksRandom(match[1])) return { rule };
    }
  }
  return null;
}
