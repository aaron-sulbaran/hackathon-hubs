import Link from "next/link";
import { CANNOT_READ, CANNOT_SAVE, CONFIG_MISTAKE, needsShown, nothingNeeded, pressed, type HomeInput, type HomeNeed } from "@/lib/web/home";
import { Count } from "./Bar";
import { NeedKeys, NoteForm, SaidLine, type NeedKey } from "./Keys";

// "Needs you": one row for each thing that waits for this person, the first four
// in sight and the rest behind one plain line. What each key posts is worked out
// here, on the server, from the page's data; the browser gets the post, never the board.

/** Stands in for what a person will type, so the data can say what the key posts. The key puts the typed words in its place. */
const TYPED_IN_THE_BROWSER = "typed in the browser";

function keysOf(input: HomeInput, need: HomeNeed): NeedKey[] {
  return need.keys.flatMap((label) => {
    const result = pressed(input, need, label, need.field === null ? undefined : TYPED_IN_THE_BROWSER);
    return result ? [{ label, post: result.post, said: result.said }] : [];
  });
}

function NeedActs({ input, need }: { input: HomeInput; need: HomeNeed }) {
  if (need.kind === "connect") {
    return need.keys.map((label) => (
      <Link key={label} className="press" href="/connect">
        {label}
      </Link>
    ));
  }
  const keys = keysOf(input, need);
  if (need.kind === "question") {
    const send = keys[0];
    if (!send) return null;
    const { title: _typedLater, ...post } = send.post;
    return <NoteForm id={`need-${need.id}`} label={need.field ?? ""} send={send.label} note={{ kind: "answer", key: { label: send.label, post, said: send.said } }} />;
  }
  return <NeedKeys keys={keys} />;
}

function NeedRow({ input, need }: { input: HomeInput; need: HomeNeed }) {
  return (
    <li className="need">
      <span className="switch needs" aria-hidden="true"></span>
      <p className="q">
        {need.sentence}
        {need.small !== "" && <small>{need.small}</small>}
      </p>
      <div className="acts">
        <NeedActs input={input} need={need} />
      </div>
    </li>
  );
}

/** A row for something that is wrong with the hub itself: the sentence, and the reason under it. No keys. */
function WrongRow({ sentence, reason }: { sentence: string; reason: string }) {
  return (
    <li className="need">
      <span className="switch needs" aria-hidden="true"></span>
      <p className="q">
        {sentence}
        <small>{reason}</small>
      </p>
    </li>
  );
}

export function Needs({ input, needs, error, configError, writesOff }: { input: HomeInput; needs: HomeNeed[]; error: string | null; configError: string | null; writesOff: string | null }) {
  const { shown, more } = needsShown(needs);
  const rest = needs.slice(shown.length);
  // With the hub unread the board is empty, and an empty board proves nothing: the row that says nothing waits is left out.
  const nothing = needs.length === 0 && error === null ? nothingNeeded(input) : null;
  return (
    <section id="needs" aria-labelledby="h-needs">
      <div className="head">
        <h2 id="h-needs">
          Needs you
          <Count count={needs.length} />
        </h2>
      </div>
      <SaidLine />
      {writesOff !== null ? (
        <p className="meta">{CANNOT_SAVE}</p>
      ) : (
        <noscript>
          <p className="meta">{CANNOT_SAVE}</p>
        </noscript>
      )}
      <ul id="list">
        {error !== null && <WrongRow sentence={CANNOT_READ} reason={error} />}
        {configError !== null && <WrongRow sentence={CONFIG_MISTAKE} reason={configError} />}
        {shown.map((need) => (
          <NeedRow key={need.id} input={input} need={need} />
        ))}
        {nothing !== null && (
          <li className="need">
            <span className="switch on" aria-hidden="true"></span>
            <p className="q">
              {nothing.sentence}
              {nothing.small !== "" && <small>{nothing.small}</small>}
            </p>
          </li>
        )}
      </ul>
      {more !== null && (
        <details>
          <summary className="plain">{more}</summary>
          <ul>
            {rest.map((need) => (
              <NeedRow key={need.id} input={input} need={need} />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
