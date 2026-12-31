import Link from "next/link";
import { WHOLE_SCHEDULE, type HomeScheduleRow } from "@/lib/web/home";

// "Schedule": the next four entries, the one that is on now lit. As soon as one
// time names its day the section says so with the class "days", which gives every
// time the wider column. A row with a place opens to it.

export function Schedule({ rows, empty, whole }: { rows: HomeScheduleRow[]; empty: string | null; whole: boolean }) {
  const days = rows.some((row) => row.day);
  return (
    <section id="schedule" aria-labelledby="h-sched" className={days ? "days" : undefined}>
      <h2 id="h-sched">Schedule</h2>
      <ul className="rows">
        {rows.map((row) => (
          <li key={row.id} className={row.lit ? "now" : undefined}>
            {row.where !== null ? (
              <details>
                <summary>
                  <span className="at">{row.at}</span>
                  <b>{row.title}</b>
                </summary>
                <div className="more">
                  <p>{row.where}</p>
                </div>
              </details>
            ) : (
              <div className="flat">
                <span className="at">{row.at}</span>
                <b>{row.title}</b>
              </div>
            )}
          </li>
        ))}
        {rows.length === 0 && (
          <li>
            <div className="flat none">{empty}</div>
          </li>
        )}
      </ul>
      {whole && (
        <Link className="plain" href={WHOLE_SCHEDULE.href}>
          {WHOLE_SCHEDULE.label}
        </Link>
      )}
    </section>
  );
}
