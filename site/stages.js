// What the clock means right now. One line, one sentence, up to four points. Text and times: ANSWERS-CTO.md, section 4.
export const STAGES = {
  before: ['Get everyone connected.', 'A broken invite takes a minute at home and much longer at the venue.', ['Accept the GitHub invite.', 'Paste the line into your agent.', 'Ask your agent to fill in the rules, tracks and schedule.']],
  first: ['Decide before anyone builds.', 'Research for an hour, then pick one idea together.', ['Give each agent one question and a time limit.', 'Write each serious idea as a page.', 'Split the work so no two people own the same files.']],
  building: ['Always have something to submit.', 'Get one path working from start to finish. Then make it better.', ['Tag every version that runs.', 'Start a draft on the submission site as soon as it opens.', 'Merge your own work when the checks pass.']],
  halfway: ['Cut what isn’t running yet.', 'If it needs luck to work in time, leave it out.', ['Keep the last version that ran.', 'Move the rest to “what’s next”.', 'Sleep in turns.']],
  three: ['Stop adding features.', 'Only fixes from here, and one person deploys.', ['Record a backup demo from a clean run.', 'Read the description out loud and cut what you can’t back up.', 'Decide who presents.']],
  last: ['Submit now, fix after.', 'Send what you have. Most sites let you edit until the deadline.', ['Open every link in a logged-out window.', 'Check that every teammate is on the submission.', 'Go through the submission checklist.']],
  submitted: ['Practice the demo.', 'Submitting and presenting are two different times.', ['Time it on the phones and wifi you will use.', 'Read what the judges score.', 'Have the backup video open.', 'After each judge, write a judge note.']],
  after: ['Write down what you learned.', 'Three lines are enough. They start your next hub.', ['What worked, what you cut, what to ask on day one.', 'Delete the hub’s GitHub token.', 'Make a new link, so the old one stops working.']],
};
// minutes left, minutes in all, and whether it is submitted. left is null before the start.
export const stageAt = (left, total, submitted) => (left === null ? 'before' : submitted || left <= 0 ? (left <= -720 ? 'after' : 'submitted') : left <= 60 ? 'last' : left <= 180 ? 'three' : left <= total / 2 ? 'halfway' : total - left < 60 ? 'first' : 'building');
