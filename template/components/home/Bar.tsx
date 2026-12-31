import { Mark } from "./Mark";
import { WhoLine, type WhoRow } from "./WhoLine";

// The page's own header and, on a phone, its tabs: the mark, the event's name with
// who the page is built for under it, and the five parts of the page.

/** The number of rows in "Needs you"; grey with a zero when there are none. */
export function Count({ count }: { count: number }) {
  return <span className={count === 0 ? "count none" : "count"}>{count}</span>;
}

function PartLinks({ count }: { count: number }) {
  return (
    <>
      <a href="#needs">
        Needs you
        <Count count={count} />
      </a>
      <a href="#work">Work</a>
      <a href="#posts">Posts</a>
      <a href="#schedule">Schedule</a>
      <a href="#handbook">Handbook</a>
    </>
  );
}

export function Bar({ eventName, line, who, people, count }: { eventName: string; line: string; who: string | null; people: WhoRow[]; count: number }) {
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
        <PartLinks count={count} />
      </nav>
    </header>
  );
}

export function Tabs({ count }: { count: number }) {
  return (
    <nav className="tabs" aria-label="Parts of the hub">
      <PartLinks count={count} />
    </nav>
  );
}
