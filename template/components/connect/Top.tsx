import Link from "next/link";
import type { ConnectView } from "@/lib/web/connect";
import { MarkOnGround } from "@/components/home/Mark";
import { WhoList } from "./Names";

// The page's own header: the mark, the event's name as the way to the hub, and
// under it who the page is for.

export function Top({ eventName, view }: { eventName: string; view: ConnectView }) {
  return (
    <header className="top">
      <div className="who-us">
        <MarkOnGround />
        <span>
          <b id="event">
            <Link href="/">{eventName}</Link>
          </b>
          {view.as !== null && <WhoList as={view.as} who={view.who} people={view.people} />}
        </span>
      </div>
    </header>
  );
}
