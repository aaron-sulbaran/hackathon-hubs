import Link from "next/link";
import { oneLine } from "@/lib/hub/schema.mjs";
import { ALL_POSTS, NO_POSTS, type HomeInput, type HomePost } from "@/lib/web/home";
import type { HubEvent } from "@/lib/web/types";
import { NoteForm } from "./Keys";

// "Latest posts": the newest six, each a row that opens to the rest of the post
// and a reply, and under them the link to the page of all posts, where the older
// ones are. Whatever a post says is its author's text and is shown as text.
// There is no reply under your own posts or your agent's: to your own agent you
// speak in its chat, and a form here would promise that it acts on the note.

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

export function Posts({ input, posts }: { input: HomeInput; posts: HomePost[] }) {
  const eventOf = new Map(input.board.activity.map((event) => [event.id, event]));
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
      {posts.length > 0 && (
        <Link className="plain" href={ALL_POSTS.href}>
          {ALL_POSTS.label}
        </Link>
      )}
    </section>
  );
}
