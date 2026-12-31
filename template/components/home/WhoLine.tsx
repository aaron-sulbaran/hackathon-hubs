"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { useHub } from "@/components/HubContext";

// The header's second line says who the page is built for. Pressing it opens the
// list of people in place. Choosing one saves the choice, closes the list, puts
// the focus back on the line and asks the server for the page again. It is not a
// login: it only says whose name goes on what is posted from this device.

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
  const [, startTransition] = useTransition();
  const list = useRef<HTMLDetailsElement>(null);
  const secondLine = useRef<HTMLElement>(null);

  // A key pressed while nobody is chosen asks for this list: open it and bring it into view.
  useEffect(() => {
    if (!pickerOpen || !list.current) return;
    list.current.open = true;
    secondLine.current?.focus();
  }, [pickerOpen]);

  const choose = (id: string) => {
    setWho(id);
    setPickerOpen(false);
    if (list.current) list.current.open = false;
    secondLine.current?.focus();
    startTransition(() => router.refresh());
  };

  return (
    <details
      ref={list}
      onToggle={(event) => {
        if (!event.currentTarget.open) setPickerOpen(false);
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
