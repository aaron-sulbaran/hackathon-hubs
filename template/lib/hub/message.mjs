// The one line a teammate pastes into their agent, and the one message around it.
// Setup, the connect screen and the board all take the words from here, so they never differ.
// No email, no key and no unlock link ever goes in here, except the link a caller hands over for the team's own message.

/**
 * The line for an agent. With `id` it says who the person is, so it is for that person alone:
 * a teammate who pasted it would connect as them.
 * @param {{ repo: string, slug: string, id?: string }} hub `repo` is owner/name on GitHub, `slug` the event's short name.
 */
export const agentLine = ({ repo, slug, id }) => `Set me up on our hub. ${id ? `I am ${id}. ` : ''}Clone github.com/${repo} into ~/${slug}/hub and follow its docs/agent-prompt.md.`;

/**
 * The message a person gets. With `id` and `login` it is for one person; without them it is for the whole team.
 * `invite` is false when setup knows they already have access: that step is left out and the others renumber.
 * `link` is the team's unlock link, for the team's own message only.
 * @param {{ event: string, repo: string, slug: string, branch?: string, id?: string, login?: string, invite?: boolean, link?: string }} hub
 */
export function message({ event, repo, slug, branch = 'main', id, login, invite = true, link }) {
  const steps = [];
  if (invite) steps.push(`Sign in to GitHub${login ? ` as @${login}` : ''}, open https://github.com/${repo} and accept the invite.`);
  steps.push(`Paste this line into your coding agent:\n\n${agentLine({ repo, slug, id })}\n`);
  steps.push(link ? `Open the board with this link, then tap your name: ${link}` : 'Open the board with the link you get privately, then tap your name.');
  return [
    `Our hub for ${event} is up. About five minutes:`,
    '',
    ...steps.map((step, index) => `${index + 1}. ${step}`),
    '',
    ...(id ? [] : ['Your agent asks who you are.']),
    `If your agent can't find the repo, or it runs in the cloud, open https://github.com/${repo}/blob/${branch}/docs/agent-prompt.md in your browser and paste the whole box into your agent instead.`,
  ].join('\n');
}
