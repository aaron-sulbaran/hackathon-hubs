"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { APP_ROOT } from "@/lib/web/base-path";
import { COPIED_COOKIE, type ConnectPart, type ConnectStep, type ConnectView } from "@/lib/web/connect";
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
  document.cookie = `${COPIED_COOKIE}=${value}; path=${APP_ROOT}; max-age=${COPIED_FOR_SECONDS}; SameSite=Lax`;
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
  const [saysCopiedAgain, setSaysCopiedAgain] = useState(false);
  const words = useRef<HTMLDivElement>(null);
  const wasInTheWords = useRef(false);

  useEffect(() => {
    if (!saysCopiedAgain) return;
    const timer = window.setTimeout(() => setSaysCopiedAgain(false), SAYS_SO_FOR_MS);
    return () => window.clearTimeout(timer);
  }, [saysCopiedAgain]);

  // The agent's post takes the box and its keys off the page. A focus that was on one of them would be lost, so it goes to the title.
  useLayoutEffect(() => {
    if (view.step === "connected" && wasInTheWords.current && document.activeElement === document.body) title.current?.focus();
    wasInTheWords.current = false;
  }, [view.step]);

  const { start, waiting, connected } = view;
  const wasCopied = view.line !== null && copiedLine === view.line;
  const wasRefused = view.line !== null && refusedLine === view.line;
  const justSaved = view.copied !== null && lastSaved === view.copied;

  const shownStep = (): ConnectStep => {
    if (view.step === "connected") return "connected";
    // The line can only be copied by hand where it stands.
    if (wasRefused) return "start";
    return wasCopied && waiting !== null ? "waiting" : view.step;
  };

  const rememberTheCopy = () => {
    if (view.copied !== null) saveCopied(view.copied);
    flushSync(() => {
      setRefusedLine(null);
      setCopiedLine(view.line);
      setLastSaved(view.copied);
    });
    if (view.copied !== null) againKey.current?.focus();
  };

  const copyTheLine = async (): Promise<boolean> => {
    if (view.line === null) return false;
    if (await copyText(view.line)) {
      rememberTheCopy();
      return true;
    }
    flushSync(() => setRefusedLine(view.line));
    copyKey.current?.focus();
    if (line.current) selectAllOf(line.current);
    return false;
  };

  const copyAgain = async () => {
    if (!(await copyTheLine())) return;
    setSaysCopiedAgain(true);
    router.refresh();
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
                {/* Copied by hand counts too. The browser takes the selection after this event, so the box must still be there then. */}
                <code className="code" id="line" ref={line} onCopy={() => window.setTimeout(rememberTheCopy, 0)}>
                  {view.line}
                </code>
                <button className="press" id="copy" type="button" ref={copyKey} onClick={() => void copyTheLine()}>
                  {start.key}
                </button>
              </div>
              {wasRefused && (
                <p className="sorry" role="status">
                  {view.refused}
                </p>
              )}
              <p>{waiting === null && wasCopied ? start.copied : start.paste}</p>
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
