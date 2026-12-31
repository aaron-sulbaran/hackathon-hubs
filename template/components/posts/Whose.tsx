import Link from "next/link";
import type { PostsPage } from "@/lib/web/posts-page";
import { EveryoneOutlet, PersonOutlet } from "./Outlets";

// Whose posts the page shows: everyone's, or one teammate's with their agent's.
// A column on the right, and on a phone one line of names over the posts.

export function Whose({ whose }: { whose: PostsPage["whose"] }) {
  return (
    <section className="right whose" aria-labelledby="h-whose">
      <h2 id="h-whose">{whose.heading}</h2>
      <ul className="rows">
        {whose.entries.map((entry) => (
          <li key={entry.href}>
            <Link href={entry.href} aria-current={entry.chosen ? "true" : undefined}>
              {entry.cable === null ? <EveryoneOutlet /> : <PersonOutlet cable={entry.cable} />}
              <span>
                <b>{entry.name}</b>
                <small className="meta">{entry.small}</small>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
