import type { CSSProperties } from "react";
import { takeBackPost, type HomeClock } from "@/lib/web/home";
import { CopyLine, RunLines } from "./Keys";

// The time: the big line, the bar that drains from the start to the deadline, and
// the lines under it. There is no timer in the browser; the page is asked for
// again every 20 seconds, which moves the clock.

const DIGITS_AND_COLONS = /^[\d:]+$/;

export function Clock({ clock }: { clock: HomeClock }) {
  const long = clock.kind === "before" || clock.kind === "no-dates";
  return (
    <section className="time" aria-labelledby="h-time">
      <div className={long ? "clock long" : "clock"}>
        <h1 id="h-time" className={clock.titleHidden ? "sr" : undefined}>
          {clock.title}
        </h1>
        <div className="left" id="left" role={clock.timer ? "timer" : undefined} aria-label={clock.label}>
          {clock.big.map((part, index) => (DIGITS_AND_COLONS.test(part) ? [...part].map((numeral, place) => <i key={`${index}-${place}`}>{numeral}</i>) : <em key={index}>{part}</em>))}
        </div>
      </div>
      <div className="when">
        {clock.left !== null && (
          <div className="groove" style={{ "--w": `${(clock.left * 100).toFixed(1)}%` } as CSSProperties}>
            <span></span>
          </div>
        )}
        <RunLines lines={clock.lines} takeBack={clock.takeBack ? takeBackPost() : null} />
        {clock.copy !== null && <CopyLine line={clock.copy} />}
      </div>
    </section>
  );
}
