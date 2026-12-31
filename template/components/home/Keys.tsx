"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useAct, useHub } from "@/components/HubContext";
import type { WebEventInput } from "@/lib/web/event-input";
import { answerPost, agentNotePost, replyPost, type HomeAct, type HomePost } from "@/lib/web/home";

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

const SayContext = createContext<(words: string | null) => void>(() => {});

/**
 * The one line under the heading that says what the last press did. It is empty
 * and hidden until a key of the list is pressed, takes the focus when it speaks,
 * and stays through the refresh that removes the row, until the next press.
 */
export function LineThatStays({ children }: { children: ReactNode }) {
  const [said, setSaid] = useState<{ words: string; turn: number } | null>(null);
  const line = useRef<HTMLParagraphElement>(null);
  const say = useCallback((words: string | null) => setSaid((before) => (words === null ? null : { words, turn: (before?.turn ?? 0) + 1 })), []);
  useEffect(() => {
    if (said) line.current?.focus();
  }, [said]);
  return (
    <SayContext.Provider value={say}>
      <p className="said" role="status" tabIndex={-1} hidden={said === null} ref={line}>
        {said?.words}
      </p>
      {children}
    </SayContext.Provider>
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

/** What stands under the keys when a save failed. */
function NotSaved({ failed, again, off }: { failed: boolean; again: () => void; off: boolean }) {
  return (
    <>
      {/* The region is always there, so a screen reader announces the line when it arrives. */}
      <div role="status">{failed && <p className="said">Not saved. Your words are still here.</p>}</div>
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

export type NoteFor = { kind: "answer"; key: TypedKey } | { kind: "agent"; name: string } | { kind: "reply"; post: Pick<HomePost, "name" | "ref"> };

/** The design's note form. Send with nothing typed posts nothing and puts the focus in the field. */
export function NoteForm({ id, label, send, note }: { id: string; label: string; send: string; note: NoteFor }) {
  const say = useContext(SayContext);
  const { save, slow, failed, off } = useSave();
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
    void save(post, () => {
      input.value = "";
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
      <input className="field" id={id} autoComplete="off" ref={field} />
      <Key look="press" label={send} sending={slow} off={off} />
      <NotSaved failed={failed} again={submit} off={off} />
    </form>
  );
}

// ---------- the lines under the bar, with the way back from "submitted" ----------

/** The line that names who marked the project starts with this word; the plain button stands after it. */
const MARK_LINE_STARTS = "Marked";

export function RunLines({ lines, takeBack }: { lines: string[]; takeBack: HomeAct | null }) {
  const { save, slow, failed, off } = useSave();
  const press = () => {
    if (takeBack) void save(takeBack, () => {});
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
  return (
    <button className="press" type="button" onClick={() => void navigator.clipboard?.writeText(line).catch(() => {})}>
      Copy that line
    </button>
  );
}
