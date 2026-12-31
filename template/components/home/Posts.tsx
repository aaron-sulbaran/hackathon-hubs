import Link from "next/link";
import { oneLine } from "@/lib/hub/schema.mjs";
import { ALL_POSTS, homePosts, NO_POSTS, type HomeInput, type HomePost } from "@/lib/web/home";
import type { HubEvent } from "@/lib/web/types";
import { NoteForm } from "./Keys";

// "Latest posts": the newest six, each a row that opens to the rest of the post
// and a reply. Whatever a post says is its author's text and is shown as text.
// There is no reply under your own posts or your agent's: to your own agent you
// speak in its chat, and a form here would promise that it acts on the note.

/** The posts that come after the last one shown, in the same words, from the same function, and whether there are more after those. */
function postsAfter(input: HomeInput, last: HomePost | undefined): ReturnType<typeof homePosts> {
  const none = { posts: [], older: false };
  if (!last) return none;
  const place = input.board.activity.findIndex((event) => event.id === last.id);
  if (place < 0) return none;
  return homePosts({ ...input, board: { ...input.board, activity: input.board.activity.slice(place + 1) } });
}

export function PostRow({ post, event, who }: { post: HomePost; event: HubEvent | undefined; who: string | null }) {
  const branch = event?.data.branch;
  const own = event !== undefined && event.by === who;
  // The row's line is built from the post's text in one line. When it holds all of it, the text is not said again.
  const saidInTheLine = post.text.includes(oneLine(event?.text));
  return (
    <li>
      <details>
        <summary>
          <span className="at">{post.at}</span>
          <span>
            <span className="by">{post.by}</span>
            {post.from !== "" && <> <span className="from">{post.from}</span></>}
            <br />
            {post.text}
          </span>
        </summary>
        <div className="more">
          {post.about !== null && !post.text.includes(post.about) && <p>{post.about}</p>}
          {event?.text && !saidInTheLine && <p>{event.text}</p>}
          {typeof branch === "string" && <p className="code">{branch}</p>}
          {event?.via === "web" && <p className="meta">Posted from the board, which doesn’t check who is typing.</p>}
          {!own && <NoteForm id={`reply-${post.id}`} label={`Reply to ${post.by}`} send="Send" note={{ kind: "reply", post: { name: post.name, ref: post.ref }, toAgent: event?.via === "agent" }} />}
        </div>
      </details>
    </li>
  );
}

export function Posts({ input, posts, older }: { input: HomeInput; posts: HomePost[]; older: boolean }) {
  const eventOf = new Map(input.board.activity.map((event) => [event.id, event]));
  const rest = postsAfter(input, older ? posts[posts.length - 1] : undefined);
  return (
    <section id="posts" aria-labelledby="h-posts">
      <h2 id="h-posts">Latest posts</h2>
      <ul className="rows" id="feed">
        {posts.map((post) => (
          <PostRow key={post.id} post={post} event={eventOf.get(post.id)} who={input.who} />
        ))}
        {posts.length === 0 && (
          <li>
            <div className="flat none">{NO_POSTS}</div>
          </li>
        )}
      </ul>
      {older && (
        <details>
          <summary className="plain">Show older</summary>
          <ul className="rows">
            {rest.posts.map((post) => (
              <PostRow key={post.id} post={post} event={eventOf.get(post.id)} who={input.who} />
            ))}
          </ul>
          {rest.older && (
            <Link className="plain" href={ALL_POSTS.href}>
              {ALL_POSTS.label}
            </Link>
          )}
        </details>
      )}
    </section>
  );
}
