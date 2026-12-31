"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { APP_ROOT } from "@/lib/web/base-path";
import { COPIED_COOKIE, copiesTheWholeLine, type ConnectPart, type ConnectStep, type ConnectView } from "@/lib/web/connect";
import { NameRows, useChoose } from "./Names";
import { Top } from "./Top";

// The page around the scene. Every word comes from the server's view, and every
// step's words stand in the HTML; the styles show the step that data-step names.
// The script does three things: it copies, it remembers on this device that the
// line was copied, and it lets a person say who they are. When the agent's post
// arrives nothing happens here: the next fresh render brings the last step.

const COPIED_FOR_SECONDS = 24 * 60 * 60;
/** How long the key that copies again says so. */
const SAYS_SO_FOR_MS = 2000;
/** How long a copy waits for a fresh render's time. A later one is no longer the time of the copy. */
const FRESH_TIME_WITHIN_MS = 30_000;
/** The widest screen on which the scene sits in the gap between the title and the words. */
const PHONE = "(max-width: 760px)";

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function saveCopied(value: string): void {
  // The hub's own path, like the choice of who is on this device.
  document.cookie = `${COPIED_COOKIE}=${encodeURIComponent(value)}; path=${APP_ROOT}; max-age=${COPIED_FOR_SECONDS}; SameSite=Lax`;
}

function selectAllOf(element: HTMLElement): void {
  const range = document.createRange();
  range.selectNodeContents(element);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

/** On a phone the scene stands where the words leave a gap for it. Without a script the styles' own place holds. */
function useSceneInTheGap(title: string) {
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const hole = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    let here = true;
    const place = () => {
      if (!here || !root.current || !stage.current || !hole.current) return;
      const fromTheTop = hole.current.getBoundingClientRect().top - root.current.getBoundingClientRect().top;
      stage.current.style.top = window.matchMedia(PHONE).matches ? `${fromTheTop}px` : "";
    };
    place();
    window.addEventListener("resize", place);
    void document.fonts.ready.then(place);
    return () => {
      here = false;
      window.removeEventListener("resize", place);
    };
  }, [title]);
  return { root, stage, hole };
}

function Parts({ parts }: { parts: ConnectPart[] }) {
  return parts.map((part, index) => {
    if (part.href !== undefined) return <a key={index} href={part.href}>{part.text}</a>;
    if (part.code) return <code key={index} className="code">{part.text}</code>;
    return part.text;
  });
}

function Fine({ lines }: { lines: ConnectPart[][] }) {
  return lines.map((parts, index) => (
    <p key={index} className={index === 0 ? "trouble" : undefined}>
      <Parts parts={parts} />
    </p>
  ));
}

function DoneStep({ connected }: { connected: NonNullable<ConnectView["connected"]> }) {
  const { big, slip, open, team } = connected;
  const [teamCopy, setTeamCopy] = useState<"none" | "copied" | "refused">("none");
  return (
    <section className="step done-step">
      {big !== null && <p className="big">{big}</p>}
      {slip !== null && (
        <div className="slip">
          <span>{slip.at}</span>
          <p>
            <b>{slip.by}</b>
            {slip.text}
          </p>
        </div>
      )}
      <Link className="press dark" id="open" href="/">
        {open}
      </Link>
      {team !== null && (
        <>
          <button className="plain" id="more" type="button" onClick={async () => setTeamCopy((await copyText(team.message)) ? "copied" : "refused")}>
            {team.key}
          </button>
          <p className="receipt" role="status">
            {teamCopy === "copied" && team.copied}
            {teamCopy === "refused" && team.refused}
          </p>
        </>
      )}
    </section>
  );
}

export function ConnectScreen({ view, eventName, children }: { view: ConnectView; eventName: string; children: ReactNode }) {
  const router = useRouter();
  const choose = useChoose();
  const { root, stage, hole } = useSceneInTheGap(view.title);
  const title = useRef<HTMLHeadingElement>(null);
  const line = useRef<HTMLElement>(null);
  const copyKey = useRef<HTMLButtonElement>(null);
  const againKey = useRef<HTMLButtonElement>(null);
  // Each line names its person, so what was done with one says nothing about the next person's.
  const [copiedLine, setCopiedLine] = useState<string | null>(null);
  const [refusedLine, setRefusedLine] = useState<string | null>(null);
  // The saved value of the last copy. Until a fresh render brings a newer one, the server's words are older than that copy.
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [copiedAgainLine, setCopiedAgainLine] = useState<string | null>(null);
  const words = useRef<HTMLDivElement>(null);
  const wasInTheWords = useRef(false);
  // What the page shows now, for code that waited: the person may have changed in between.
  const latest = useRef(view);
  // The line of a copy whose saved time is the last render's, until a fresh render brings the time of the copy.
  const waitsForFreshTime = useRef<string | null>(null);
  const stopsWaiting = useRef<number | undefined>(undefined);
  const copiedByHand = useRef<number | undefined>(undefined);

  // This one stands before the other effects, so they and every later press find the render on the page.
  useLayoutEffect(() => {
    latest.current = view;
  });

  // The last render can be old when Copy is pressed, in a tab that was in the background. The first newer time is the copy's.
  useLayoutEffect(() => {
    const line = waitsForFreshTime.current;
    waitsForFreshTime.current = null;
    window.clearTimeout(stopsWaiting.current);
    const { copied, line: lineNow } = latest.current;
    if (line === null || copied === null || lineNow !== line) return;
    saveCopied(copied);
    setLastSaved(copied);
  }, [view.copied]);

  useEffect(
    () => () => {
      window.clearTimeout(copiedByHand.current);
      window.clearTimeout(stopsWaiting.current);
    },
    [],
  );

  useEffect(() => {
    if (copiedAgainLine === null) return;
    const timer = window.setTimeout(() => setCopiedAgainLine(null), SAYS_SO_FOR_MS);
    return () => window.clearTimeout(timer);
  }, [copiedAgainLine]);

  // The agent's post takes the box and its keys off the page. A focus that was on one of them would be lost, so it goes to the title.
  useLayoutEffect(() => {
    // On the way to waiting the focus moves from key to key inside the words, and is still there when the post arrives.
    if (view.step !== "connected") return;
    if (wasInTheWords.current && document.activeElement === document.body) title.current?.focus();
    wasInTheWords.current = false;
  }, [view.step]);

  const { start, waiting, connected } = view;
  const wasCopied = view.line !== null && copiedLine === view.line;
  const wasRefused = view.line !== null && refusedLine === view.line;
  const saysCopiedAgain = view.line !== null && copiedAgainLine === view.line;
  const justSaved = view.copied !== null && lastSaved === view.copied;

  const shownStep = (): ConnectStep => {
    if (view.step === "connected") return "connected";
    // The line can only be copied by hand where it stands.
    if (wasRefused) return "start";
    return wasCopied && waiting !== null ? "waiting" : view.step;
  };

  const rememberTheCopy = () => {
    const { copied, line: copiedNow } = latest.current;
    if (copied !== null) {
      saveCopied(copied);
      waitsForFreshTime.current = copiedNow;
      window.clearTimeout(stopsWaiting.current);
      stopsWaiting.current = window.setTimeout(() => {
        waitsForFreshTime.current = null;
      }, FRESH_TIME_WITHIN_MS);
    }
    flushSync(() => {
      setRefusedLine(null);
      setCopiedLine(copiedNow);
      setLastSaved(copied);
    });
    if (copied !== null) againKey.current?.focus();
    router.refresh();
  };

  const copyTheLine = async (): Promise<boolean> => {
    const asked = view.line;
    if (asked === null) return false;
    const worked = await copyText(asked);
    if (latest.current.line !== asked) return false;
    if (worked) {
      rememberTheCopy();
      return true;
    }
    flushSync(() => setRefusedLine(asked));
    copyKey.current?.focus();
    if (line.current) selectAllOf(line.current);
    return false;
  };

  /** Copied by hand counts too, when it is the whole line. */
  const countACopyByHand = () => {
    const asked = view.line;
    if (asked === null || !copiesTheWholeLine(window.getSelection()?.toString() ?? "", asked)) return;
    window.clearTimeout(copiedByHand.current);
    // The browser takes the selection after this event, so the box must still be there then.
    copiedByHand.current = window.setTimeout(() => {
      if (latest.current.line === asked) rememberTheCopy();
    }, 0);
  };

  const copyAgain = async () => {
    // The line this press copied: copyTheLine takes it from the same render.
    if (await copyTheLine()) setCopiedAgainLine(view.line);
  };

  return (
    <div className="hub connect" data-step={shownStep()} ref={root}>
      <Top eventName={eventName} view={view} />
      <div className="stage" id="stage" ref={stage}>
        {children}
      </div>
      <main>
        <h1 id="title" tabIndex={-1} aria-live="polite" ref={title}>
          {view.title}
        </h1>
        {view.plain !== null && (
          <noscript>
            <style>{".hub.connect #title, .hub.connect .step:has(.rows) { display: none; }"}</style>
            <h1>{view.plain.title}</h1>
          </noscript>
        )}
        <div className="hole" aria-hidden="true" ref={hole}></div>
        <div
          className="words"
          id="words"
          ref={words}
          onFocus={() => (wasInTheWords.current = true)}
          onBlur={(event) => {
            // With nothing named, the focused key itself went away or the window did: neither is a choice to leave.
            if (event.relatedTarget && !words.current?.contains(event.relatedTarget)) wasInTheWords.current = false;
          }}
        >
          {connected === null && view.line !== null && start !== null && (
            <section className="step start-step">
              <div className="line">
                <code className="code" id="line" ref={line} onCopy={countACopyByHand}>
                  {view.line}
                </code>
                <button className="press" id="copy" type="button" ref={copyKey} onClick={() => void copyTheLine()}>
                  {start.key}
                </button>
              </div>
              {wasRefused && <p className="sorry">{view.refused}</p>}
              <p>{waiting === null && wasCopied ? start.copied : start.paste}</p>
              {/* Always there, so a screen reader announces the words when they arrive. */}
              <span className="sr" role="status">
                {wasRefused && view.refused}
              </span>
            </section>
          )}
          {connected === null && waiting !== null && start !== null && (
            <section className="step waiting-step">
              <p className="big">{waiting.big}</p>
              <p>{justSaved ? start.copied : waiting.said}</p>
              <ul>
                {waiting.lines.map((words) => (
                  <li key={words}>{words}</li>
                ))}
              </ul>
              {waiting.open !== null && (
                <>
                  <Link className="press dark" href="/">
                    {waiting.open}
                  </Link>
                  <br />
                </>
              )}
              <button className="plain" id="again" type="button" ref={againKey} onClick={() => void copyAgain()}>
                {saysCopiedAgain ? waiting.againDone : waiting.again}
              </button>
              <span className="sr" role="status">
                {saysCopiedAgain && waiting.againDone}
              </span>
            </section>
          )}
          {connected !== null && <DoneStep key={view.who} connected={connected} />}
          {view.kind === "who" && (
            <section className="step start-step">
              <NameRows
                people={view.people}
                who={null}
                onChoose={(id) => {
                  choose(id);
                  // The row pressed goes away with the fresh render; the title stays.
                  title.current?.focus();
                }}
              />
            </section>
          )}
          {view.plain !== null && (
            <noscript>
              <section className="step start-step">
                <div className="line">
                  <code className="code">{view.plain.line}</code>
                </div>
                <p>{view.plain.paste}</p>
              </section>
              <div className="fine">
                <Fine lines={view.plain.fine} />
              </div>
            </noscript>
          )}
          {view.missing !== null && (
            <section className="step start-step">
              <p className="big">{view.missing.big}</p>
              <p>
                <Parts parts={view.missing.how} />
              </p>
            </section>
          )}
        </div>
        <div className="fine" id="fine">
          <Fine lines={view.fine} />
        </div>
      </main>
    </div>
  );
}
