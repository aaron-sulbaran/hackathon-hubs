"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { useHub } from "@/components/HubContext";

// The header's second line says who the page is built for. Pressing it opens the
// list of people in place, over the page. Choosing one saves the choice, closes
// the list, puts the focus back on the line and asks the server for the page
// again. Escape closes the list too, and so does moving on to something else on
// the page. It is not a login: it only says whose name goes on what is posted
// from this device.

export interface WhoRow {
  id: string;
  /** First name. */
  name: string;
  /** What the person is here for, from the team file. */
  focus: string | null;
}

export function WhoLine({ line, who, people }: { line: string; who: string | null; people: WhoRow[] }) {
  const { setWho, pickerOpen, setPickerOpen } = useHub();
  const router = useRouter();
  const [asking, startTransition] = useTransition();
  const list = useRef<HTMLDetailsElement>(null);
  const secondLine = useRef<HTMLElement>(null);
  // The key that asked for the list, and whether the focus still has to go back to it.
  const askedBy = useRef<HTMLElement | null>(null);
  const goBack = useRef(false);

  // A key pressed while nobody is chosen asks for this list: open it and bring it into view.
  useEffect(() => {
    if (!pickerOpen || !list.current) return;
    askedBy.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    list.current.open = true;
    secondLine.current?.focus();
  }, [pickerOpen]);

  /** Back to the key that asked for the list, if there is one and it is still there. */
  const backToTheKey = (): boolean => {
    const key = askedBy.current;
    askedBy.current = null;
    if (!key?.isConnected) return false;
    key.focus();
    return true;
  };

  // Once the page is built for the person chosen.
  useEffect(() => {
    if (asking || !goBack.current) return;
    goBack.current = false;
    backToTheKey();
  }, [asking]);

  const choose = (id: string) => {
    goBack.current = askedBy.current !== null;
    setWho(id);
    setPickerOpen(false);
    if (list.current) list.current.open = false;
    secondLine.current?.focus();
    startTransition(() => router.refresh());
  };

  return (
    <details
      ref={list}
      className={who === null ? "nobody" : undefined}
      onToggle={(event) => {
        if (event.currentTarget.open) return;
        setPickerOpen(false);
        if (!goBack.current) askedBy.current = null;
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !event.currentTarget.open) return;
        event.currentTarget.open = false;
        if (!backToTheKey()) secondLine.current?.focus();
      }}
      onBlur={(event) => {
        // The focus went to something outside the list. With nothing named it only left the window, and the list stays.
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }}
    >
      <summary ref={secondLine}>
        <small>{line}</small>
      </summary>
      <ul className="rows">
        {people.map((person) => (
          <li key={person.id}>
            <button className="plain" type="button" onClick={() => choose(person.id)}>
              {person.name}
              {person.focus !== null && <> <small>{person.focus}</small></>}
              {person.id === who && <> <span>you</span></>}
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
