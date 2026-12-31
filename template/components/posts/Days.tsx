import Link from "next/link";
import { PostRow } from "@/components/home/Posts";
import type { PostsPage } from "@/lib/web/posts-page";
import type { HubEvent } from "@/lib/web/types";

// The posts under a heading a day, each the home page's own row, with the way back
// to the newest over them and the link to the older ones under them.

export function Days({ page, activity, who }: { page: PostsPage; activity: HubEvent[]; who: string | null }) {
  const eventOf = new Map(activity.map((event) => [event.id, event]));
  return (
    <section className="main">
      {page.newest && (
        <Link className="plain" href={page.newest.href}>
          {page.newest.label}
        </Link>
      )}
      {page.days.map((day) => (
        <div className="day" key={day.title}>
          <h2>{day.title}</h2>
          <ul className="rows">
            {day.posts.map((post) => (
              <PostRow key={post.id} post={post} event={eventOf.get(post.id)} who={who} />
            ))}
          </ul>
        </div>
      ))}
      {page.nothing !== null && (
        <div className="day">
          <ul className="rows">
            <li>
              <div className="flat none">{page.nothing}</div>
            </li>
          </ul>
        </div>
      )}
      {page.older && (
        <Link className="plain" href={page.older.href}>
          {page.older.label}
        </Link>
      )}
    </section>
  );
}
