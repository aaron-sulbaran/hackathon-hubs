import Link from "next/link";
import type { ReactNode } from "react";
import { Mark } from "./Mark";
import { WhoLine, type WhoRow } from "./WhoLine";

// The page's own header and, on a phone, its tabs: the mark, the event's name with
// who the page is built for under it, and the five parts of the home page. On the
// home page they are links to its own parts. A deeper page says which part it
// belongs to: that one is lit, and all five lead back to the home page.

type Part = "needs" | "work" | "posts" | "schedule" | "handbook";

/** The number of rows in "Needs you"; grey with a zero when there are none. */
export function Count({ count }: { count: number }) {
  return <span className={count === 0 ? "count none" : "count"}>{count}</span>;
}

function PartLink({ part, lit, children }: { part: Part; lit: Part | undefined; children: ReactNode }) {
  if (lit === undefined) return <a href={`#${part}`}>{children}</a>;
  return (
    <Link href={`/#${part}`} aria-current={part === lit ? "page" : undefined}>
      {children}
    </Link>
  );
}

function PartLinks({ count, lit }: { count: number; lit: Part | undefined }) {
  return (
    <>
      <PartLink part="needs" lit={lit}>
        Needs you
        <Count count={count} />
      </PartLink>
      <PartLink part="work" lit={lit}>Work</PartLink>
      <PartLink part="posts" lit={lit}>Posts</PartLink>
      <PartLink part="schedule" lit={lit}>Schedule</PartLink>
      <PartLink part="handbook" lit={lit}>Handbook</PartLink>
    </>
  );
}

export function Bar({ eventName, line, who, people, count, lit }: { eventName: string; line: string; who: string | null; people: WhoRow[]; count: number; lit?: Part }) {
  return (
    <header className="bar">
      <div className="who-us">
        <Mark />
        <span>
          <b id="event">{eventName}</b>
          <WhoLine line={line} who={who} people={people} />
        </span>
      </div>
      <nav aria-label="Parts of the hub">
        <PartLinks count={count} lit={lit} />
      </nav>
    </header>
  );
}

export function Tabs({ count, lit }: { count: number; lit?: Part }) {
  return (
    <nav className="tabs" aria-label="Parts of the hub">
      <PartLinks count={count} lit={lit} />
    </nav>
  );
}
