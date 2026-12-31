import type { Viewport } from "next";
import { cookies } from "next/headers";
import { Bar, Tabs } from "@/components/home/Bar";
import { Clock } from "@/components/home/Clock";
import { Handbook } from "@/components/home/Handbook";
import { LineThatStays } from "@/components/home/Keys";
import { Needs } from "@/components/home/Needs";
import { Posts } from "@/components/home/Posts";
import { Schedule } from "@/components/home/Schedule";
import { Work } from "@/components/home/Work";
import { getHub } from "@/lib/web/get-hub";
import { headerLine, homeClock, homeHandbook, homeNeeds, homePeople, homePosts, homeSchedule, leadsToWholeSchedule, pageInput, WHO_COOKIE, whoFrom } from "@/lib/web/home";
import { nameToPick } from "@/lib/web/people";
import "./home.css";

export const dynamic = "force-dynamic";

/** The page's own color, for the browser's bars around it. */
export const viewport: Viewport = { themeColor: "#1F1F1D" };

// The home page in the power strip look: the time, what needs this person, who is
// on what, the latest posts, the schedule and the handbook. It is built here, on
// the server, from the page's data (lib/web/home.ts) and only laid out by the parts
// in components/home, so every fact stands in the HTML whether or not a script runs.

export default async function HomePage() {
  const { board, pages, agenda, nowIso, config, error, configError, writesOff } = await getHub();
  const who = whoFrom(
    (await cookies()).get(WHO_COOKIE)?.value,
    board.people.map((person) => person.id),
  );
  const input = pageInput({ board, agenda, nowIso }, who);
  const clock = homeClock(input);
  const needs = homeNeeds(input);
  const people = homePeople(input);
  const { posts, older } = homePosts(input);
  const schedule = homeSchedule(input);
  const handbook = homeHandbook(pages);
  const line = headerLine(input);
  const beforeTheStart = clock.kind === "before";
  const team = board.people.map((person) => ({ id: person.id, name: nameToPick(person, board.people), focus: person.focus ?? null }));

  return (
    <div className="hub flat">
      <Bar eventName={config.event.name} line={line} who={who} people={team} count={needs.length} />
      {/* "Take it back" is in the clock and the line it answers on is in the list, so the line goes around both. */}
      <LineThatStays>
        <main>
          <Clock clock={clock} />
          <div className={beforeTheStart ? "grid early" : "grid"}>
            <Needs input={input} needs={needs} error={error} configError={configError} writesOff={writesOff} />
            <Work input={input} people={people} />
            <Posts input={input} posts={posts} older={older} />
            <Schedule rows={schedule.rows} empty={schedule.empty} whole={leadsToWholeSchedule(input)} />
          </div>
          <Handbook rows={handbook} />
        </main>
      </LineThatStays>
      <Tabs count={needs.length} />
    </div>
  );
}
