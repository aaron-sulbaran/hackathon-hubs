"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useAct, useHub } from "@/components/HubContext";
import type { WebEventInput } from "@/lib/web/event-input";
import { answerPost, agentNotePost, notePosted, replyPost, type HomeAct, type HomePost } from "@/lib/web/home";

// Every key on the home page that posts. What a key posts, and the line that
// stays after it, are the page's data: the server hands each key its post, and
// only what a person typed is added here. A key that is still sending after a
// moment reads "Sending" and keeps its width; a save that fails says so under
// the keys and leaves what was typed where it is.

const SLOW_AFTER_MS = 400;

/** A post of a "Needs you" row and the line that stays once it is saved. */
export interface NeedKey {
  label: string;
  post: HomeAct;
  said: string;
}

/** The same for a row with a field: the title is what the person types. */
export interface TypedKey {
  label: string;
  post: Omit<HomeAct, "title">;
  said: string;
}

// ---------- the line that stays under "Needs you" ----------

/** What the last press did, and which press it was: the same words said twice still take the focus twice. */
interface Said {
  words: string;
  turn: number;
}

const SayContext = createContext<(words: string | null) => void>(() => {});
const SaidContext = createContext<Said | null>(null);

/**
 * Stands around the clock and the list, so a key in either one speaks on the same line:
 * "Take it back" is in the clock, and the line it answers on belongs to the list.
 */
export function LineThatStays({ children }: { children: ReactNode }) {
  const [said, setSaid] = useState<Said | null>(null);
  const say = useCallback((words: string | null) => setSaid((before) => (words === null ? null : { words, turn: (before?.turn ?? 0) + 1 })), []);
  return (
    <SayContext.Provider value={say}>
      <SaidContext.Provider value={said}>{children}</SaidContext.Provider>
    </SayContext.Provider>
  );
}

/**
 * The one line under the heading that says what the last press did. It is empty
 * and hidden until a key is pressed, takes the focus when it speaks, and stays
 * through the refresh that removes the row, until the next press.
 */
export function SaidLine() {
  const said = useContext(SaidContext);
  const line = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (said) line.current?.focus();
  }, [said]);
  return (
    <p className="said" role="status" tabIndex={-1} hidden={said === null} ref={line}>
      {said?.words}
    </p>
  );
}

// ---------- one save, shared by every key ----------

function useSave() {
  const { act, who } = useAct();
  const { writesOff } = useHub();
  const [slow, setSlow] = useState(false);
  const [failed, setFailed] = useState(false);
  const out = useRef(false);

  const save = useCallback(
    async (post: HomeAct, saved: () => void): Promise<void> => {
      if (out.current) return;
      setFailed(false);
      // Nobody chosen on this device: act posts nothing and asks for the list of people in the header.
      if (who === null) {
        void act(post as Omit<WebEventInput, "by">);
        return;
      }
      out.current = true;
      const slowTimer = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
      const ok = await act(post as Omit<WebEventInput, "by">);
      window.clearTimeout(slowTimer);
      out.current = false;
      setSlow(false);
      if (ok) saved();
      else setFailed(true);
    },
    [act, who],
  );

  return { save, slow, failed, off: writesOff !== null };
}

/** A key. Without `onPress` it is the key that sends its form. */
function Key({ look, label, sending, off, onPress }: { look: "press" | "plain"; label: string; sending: boolean; off: boolean; onPress?: () => void }) {
  const [width, setWidth] = useState<number | undefined>(undefined);
  return (
    <button
      className={look}
      type={onPress ? "button" : "submit"}
      disabled={off}
      style={sending ? { width } : undefined}
      onClick={(event) => {
        setWidth(event.currentTarget.offsetWidth);
        onPress?.();
      }}
    >
      {sending ? "Sending" : label}
    </button>
  );
}

/** What stands under the keys when a save failed. Under a note that was saved, the line it leaves stands in the same place. */
function NotSaved({ failed, again, off, posted = null }: { failed: boolean; again: () => void; off: boolean; posted?: string | null }) {
  return (
    <>
      {/* The region is always there, so a screen reader announces the line when it arrives. */}
      <div role="status">{failed ? <p className="said">Not saved. Your words are still here.</p> : posted !== null && <p className="said">{posted}</p>}</div>
      {failed && (
        <button className="plain" type="button" disabled={off} onClick={again}>
          Try again
        </button>
      )}
    </>
  );
}

// ---------- the keys of a "Needs you" row ----------

/** The keys of a row with no field: the first is the key, any after it are plain. */
export function NeedKeys({ keys }: { keys: NeedKey[] }) {
  const say = useContext(SayContext);
  const { save, slow, failed, off } = useSave();
  const [last, setLast] = useState<NeedKey | null>(null);
  const press = (key: NeedKey) => {
    say(null);
    setLast(key);
    void save(key.post, () => say(key.said));
  };
  return (
    <>
      {keys.map((key, index) => (
        <Key key={key.label} look={index === 0 ? "press" : "plain"} label={key.label} sending={slow && last?.label === key.label} off={off} onPress={() => press(key)} />
      ))}
      <NotSaved failed={failed} again={() => last && press(last)} off={off} />
    </>
  );
}

// ---------- a field and its Send: an answer, a note for an agent, a reply ----------

/** An answer to a question, a note for a teammate's agent, or a reply to a post, which an agent or a person wrote. */
export type NoteFor = { kind: "answer"; key: TypedKey } | { kind: "agent"; name: string } | { kind: "reply"; post: Pick<HomePost, "name" | "ref">; toAgent: boolean };

/**
 * The design's note form. Send with nothing typed posts nothing and puts the focus in the field.
 * A note or a reply that was saved leaves one line under the field; an answer speaks on the line under the heading.
 */
export function NoteForm({ id, label, send, note }: { id: string; label: string; send: string; note: NoteFor }) {
  const say = useContext(SayContext);
  const { save, slow, failed, off } = useSave();
  const [posted, setPosted] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const submit = () => {
    const input = field.current;
    if (!input) return;
    const typed = input.value.trim();
    if (typed === "") {
      input.focus();
      return;
    }
    // The data layer builds every post from what was typed: it clips a long one and keeps the whole in the text.
    const post = note.kind === "answer" ? answerPost(note.key.post.ref ?? "", typed) : note.kind === "agent" ? agentNotePost(note.name, typed) : replyPost(note.post, typed);
    if (!post) {
      input.focus();
      return;
    }
    if (note.kind === "answer") {
      const { key } = note;
      say(null);
      void save(post, () => {
        input.value = "";
        say(key.said);
      });
      return;
    }
    // Whose agent reads it: the teammate's, or the one that wrote the post. Nobody's under what a person posted themselves.
    const readBy = note.kind === "agent" ? note.name : note.toAgent ? note.post.name : null;
    setPosted(null);
    void save(post, () => {
      input.value = "";
      setPosted(notePosted(readBy));
    });
  };
  return (
    <form
      className="note"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <label htmlFor={id}>{label}</label>
      <input className="field" id={id} autoComplete="off" disabled={off} ref={field} />
      <Key look="press" label={send} sending={slow} off={off} />
      <NotSaved failed={failed} again={submit} off={off} posted={posted} />
    </form>
  );
}

// ---------- the lines under the bar, with the way back from "submitted" ----------

/** The line that names who marked the project starts with this word; the plain button stands after it. */
const MARK_LINE_STARTS = "Marked";

export function RunLines({ lines, takeBack }: { lines: string[]; takeBack: HomeAct | null }) {
  const say = useContext(SayContext);
  const { save, slow, failed, off } = useSave();
  const press = () => {
    if (!takeBack) return;
    // The line that said the project was marked is no longer true: it goes, and the post's own words stand there once it is saved.
    say(null);
    void save(takeBack, () => say(takeBack.title));
  };
  const markLine = Math.max(0, lines.findIndex((line) => line.startsWith(MARK_LINE_STARTS)));
  const back = takeBack && (
    <>
      {" "}
      <Key look="plain" label="Take it back" sending={slow} off={off} onPress={press} />
    </>
  );
  return (
    <>
      <p className="run">
        <span>
          {lines[0]}
          {markLine === 0 && back}
        </span>
        {lines[1] !== undefined && (
          <span>
            <b>{lines[1]}</b>
            {markLine === 1 && back}
          </span>
        )}
      </p>
      {takeBack && <NotSaved failed={failed} again={press} off={off} />}
    </>
  );
}

// ---------- the key that copies the line the clock asks an agent for ----------

export function CopyLine({ line }: { line: string }) {
  const [said, setSaid] = useState<string | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(line);
      setSaid("Copied. Paste it into your agent.");
    } catch {
      setSaid(`Not copied. Tell your agent: ${line}`);
    }
  };
  return (
    <>
      <button className="press" type="button" onClick={() => void copy()}>
        Copy that line
      </button>
      <div role="status">{said !== null && <p className="said">{said}</p>}</div>
    </>
  );
}
