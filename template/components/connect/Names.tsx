"use client";

import { useRouter } from "next/navigation";
import { useRef, useTransition } from "react";
import { useHub } from "@/components/HubContext";
import type { ConnectView } from "@/lib/web/connect";

// The team as rows to press, in two places: behind "As Grace" in the header, and
// on the page itself when nobody is chosen. A choice is saved as on the home page,
// and the server is asked for the page again.

/** Saves who is on this device and asks the server for their page. */
export function useChoose(): (id: string) => void {
  const { setWho, setPickerOpen } = useHub();
  const router = useRouter();
  const [, startTransition] = useTransition();
  return (id) => {
    setWho(id);
    // A key on the home page may have asked for its own list: this answers it.
    setPickerOpen(false);
    startTransition(() => router.refresh());
  };
}

export function NameRows({ people, who, onChoose }: { people: ConnectView["people"]; who: string | null; onChoose: (id: string) => void }) {
  return (
    <ul className="rows">
      {people.map((person) => (
        <li key={person.id}>
          <button type="button" onClick={() => onChoose(person.id)}>
            {person.name}
            {person.focus !== null && <> <small>{person.focus}</small></>}
            {person.id === who && <> <span>you</span></>}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The header's second line. It opens the rows over the page, and closes as the home page's does. */
export function WhoList({ as, who, people }: { as: string; who: string | null; people: ConnectView["people"] }) {
  const choose = useChoose();
  const list = useRef<HTMLDetailsElement>(null);
  const secondLine = useRef<HTMLElement>(null);

  const close = () => {
    if (list.current) list.current.open = false;
    secondLine.current?.focus();
  };

  return (
    <details
      id="me"
      ref={list}
      onKeyDown={(event) => {
        if (event.key === "Escape" && event.currentTarget.open) close();
      }}
      onBlur={(event) => {
        // The focus went to something outside the list. With nothing named it only left the window, and the list stays.
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }}
    >
      <summary ref={secondLine}>
        <small>{as}</small>
      </summary>
      <NameRows
        people={people}
        who={who}
        onChoose={(id) => {
          choose(id);
          close();
        }}
      />
    </details>
  );
}
