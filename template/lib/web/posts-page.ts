import { dayKey, formatLongDay, formatStamp, formatTime } from "./format";
import { cableAt, homePosts, isPost, NO_POSTS, type Cable, type HomeInput, type HomePost } from "./home";
import { nameToPick } from "./people";
import type { HubEvent, Person } from "./types";

// What the page of all posts, /posts, is built from: the title, the rows under a
// heading a day, whose posts they are, and the links to the older ones and back,
// as plain data. The rows are the home page's, from the same function. The page
// only lays this out, so it works without a script.

/** What the address asks for, as Next hands it over. */
export interface PostsQuery {
  by?: string | string[];
  before?: string | string[];
}

export interface WhoseEntry {
  /** The teammate's id; null for "Everyone". */
  id: string | null;
  name: string;
  small: string;
  href: string;
  chosen: boolean;
  /** The teammate's cable, as on the home page; null for "Everyone". */
  cable: Cable | null;
}

export interface PostsDay {
  /** "Sunday, Jan 17" */
  title: string;
  posts: HomePost[];
}

export interface PostsPage {
  title: string;
  whose: { heading: string; entries: WhoseEntry[] };
  newest: { label: string; href: string } | null;
  days: PostsDay[];
  nothing: string | null;
  older: { label: string; href: string } | null;
}

const POSTS_PATH = "/posts";
const POSTS_A_PAGE = 50;

/** Only ids the board holds are passed in here, never the text of the address. Each goes in as one value, whatever a hand-written id holds. */
function postsHref(by: string | null, before?: string): string {
  const asked = [by !== null && `by=${encodeURIComponent(by)}`, before !== undefined && `before=${encodeURIComponent(before)}`].filter(Boolean);
  return asked.length > 0 ? `${POSTS_PATH}?${asked.join("&")}` : POSTS_PATH;
}

function counted(count: number): string {
  if (count === 0) return "No posts yet.";
  return `${count} ${count === 1 ? "post" : "posts"}.`;
}

/** "2:02 AM" for a post that came today, else "Fri 7:18 PM". The no-break space keeps AM on the line of its time. */
function whenPosted(atMs: number, nowMs: number): string {
  const when = dayKey(atMs) === dayKey(nowMs) ? formatTime(atMs) : formatStamp(atMs);
  return when.replace(/\s(?=[AP]M$)/, "\u00a0");
}

function whoseEntries({ board, nowMs }: HomeInput, posted: HubEvent[], chosen: Person | null): WhoseEntry[] {
  const everyone: WhoseEntry = { id: null, name: "Everyone", small: counted(posted.length), href: postsHref(null), chosen: chosen === null, cable: null };
  const teammates = board.people.map((person, index) => {
    const own = posted.filter((event) => event.by === person.id);
    const newest = own[0];
    const count = counted(own.length);
    return {
      id: person.id,
      name: nameToPick(person, board.people),
      small: newest ? `${count} The last one ${whenPosted(Date.parse(newest.at), nowMs)}.` : count,
      href: postsHref(person.id),
      chosen: chosen !== null && person.id === chosen.id,
      cable: cableAt(index),
    };
  });
  return [everyone, ...teammates];
}

/** The rows in groups that follow each other, one a day of the event's own calendar. */
function byDay(posts: HomePost[], events: HubEvent[]): PostsDay[] {
  const postedAt = new Map(events.map((event) => [event.id, Date.parse(event.at)]));
  const days: (PostsDay & { key: string })[] = [];
  for (const post of posts) {
    const atMs = postedAt.get(post.id) ?? Number.NaN;
    const key = dayKey(atMs);
    const last = days[days.length - 1];
    if (last?.key === key) last.posts.push(post);
    else days.push({ key, title: formatLongDay(atMs), posts: [post] });
  }
  return days.map(({ title, posts: ofTheDay }) => ({ title, posts: ofTheDay }));
}

export function postsPage(input: HomeInput, query: PostsQuery = {}): PostsPage {
  const { board } = input;
  const posted = board.activity.filter(isPost);
  // Only a name in the address picks a person. Without one, a team entry that has no id must not match.
  const asked = typeof query.by === "string" && query.by !== "" ? query.by : null;
  const person = asked === null ? null : (board.people.find((candidate) => candidate.id === asked) ?? null);
  const name = person && nameToPick(person, board.people);
  const by = person?.id ?? null;

  const listed = person ? posted.filter((event) => event.by === person.id) : posted;
  const place = listed.findIndex((event) => event.id === query.before);
  // A post with nothing after it starts no page: the page is then as usual, from the newest.
  const startsAfterAPost = place >= 0 && place < listed.length - 1;
  const fromHere = startsAfterAPost ? listed.slice(place + 1) : listed;

  const { posts, older } = homePosts({ ...input, board: { ...board, activity: fromHere } }, POSTS_A_PAGE);
  const lastShown = posts[posts.length - 1];
  const nothing = name === null ? NO_POSTS : `Nothing from ${name} yet.`;

  return {
    title: name === null ? "All posts" : `${name}’s posts`,
    whose: { heading: "Whose posts", entries: whoseEntries(input, posted, person) },
    newest: startsAfterAPost ? { label: "Back to the newest", href: postsHref(by) } : null,
    days: byDay(posts, fromHere),
    nothing: posts.length === 0 ? nothing : null,
    older: older && lastShown ? { label: "Show older", href: postsHref(by, lastShown.id) } : null,
  };
}

/** True on the page of all posts, which brings its own header and tabs. */
export function isPostsPath(pathname: string): boolean {
  return pathname === POSTS_PATH;
}
