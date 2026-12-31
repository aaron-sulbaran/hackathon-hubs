import Link from "next/link";
import type { ConnectView } from "@/lib/web/connect";
import { WhoList } from "./Names";

// The page's own header: the mark, the event's name as the way to the hub, and
// under it who the page is for.

/** The mark, drawn in place so the look can color it: the body first, then the face on it. */
function Mark() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <path fill="#141412" d="M11 5.5h42a3 3 0 0 1 3 3v35a3 3 0 0 1-3 3h-42a3 3 0 0 1-3-3v-35a3 3 0 0 1 3-3zM4 49.5h56a3 3 0 0 1 3 3v2.5a3 3 0 0 1-3 3h-56a3 3 0 0 1-3-3v-2.5a3 3 0 0 1 3-3z" />
      <path fill="#FFE600" d="M20.2 12h5.4v15.5h-5.4zM38.4 15.3h5.4v12.2h-5.4zM27.2 32h9.6v4a4.8 4.8 0 0 1-9.6 0z" />
    </svg>
  );
}

export function Top({ eventName, view }: { eventName: string; view: ConnectView }) {
  return (
    <header className="top">
      <div className="who-us">
        <Mark />
        <span>
          <b>
            <Link href="/">{eventName}</Link>
          </b>
          {view.as !== null && <WhoList as={view.as} who={view.who} people={view.people} />}
        </span>
      </div>
    </header>
  );
}
