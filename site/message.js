// The one line a teammate pastes into their agent, and the one message around it. Every place uses these two: setup, the connect screen, the hub.
// Text and rules: ANSWERS-CTO.md, section 9. No email, no key and no unlock link ever goes in here, except the team's own <UNLOCK_LINK> slot.
export const agentLine = ({ repo, slug, id }) => `Set me up on our hub. ${id ? `I am ${id}. ` : ''}Clone github.com/${repo} into ~/${slug}/hub and follow its docs/agent-prompt.md.`;
// id and login: for one person. Without them it is for the whole team. invite: false when setup knows they already have access.
export function message({ event, repo, slug, branch = 'main', id, login, invite = true, link }) {
  const steps = [];
  if (invite) steps.push(`Sign in to GitHub${login ? ` as @${login}` : ''}, open https://github.com/${repo} and accept the invite.`);
  steps.push(`Paste this line into your coding agent:\n\n${agentLine({ repo, slug, id })}\n`);
  steps.push(link ? `Open the board with this link, then tap your name: ${link}` : 'Open the board with the link you get privately, then tap your name.');
  return [`Our hub for ${event} is up. About five minutes:`, '', ...steps.map((s, i) => `${i + 1}. ${s}`), '',
    ...(id ? [] : ['Your agent asks who you are.']),
    `If your agent can't find the repo, or it runs in the cloud, open https://github.com/${repo}/blob/${branch}/docs/agent-prompt.md in your browser and paste the whole box into your agent instead.`].join('\n');
}
