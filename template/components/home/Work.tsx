import Link from "next/link";
import { ALL_WORK, connectedLine, homePosts, type HomeInput, type HomePerson, type HomePost } from "@/lib/web/home";
import { FlatOutlet } from "./FlatOutlet";
import { NoteForm } from "./Keys";

// "Who is on what": one row a person, with the drawn strip down the side, one
// outlet to a row. A row opens to what the person is here for, every file their
// agent has open, their newest post, and a note for their agent. Your own row has
// no note, and neither has the row of somebody whose agent is not connected:
// to your own agent you speak in its chat, and nobody would read the other.

/** The person's newest post, in the words the list of posts would use for it. */
function newestPostOf(input: HomeInput, id: string): HomePost | null {
  const own = input.board.activity.filter((event) => event.by === id);
  return homePosts({ ...input, board: { ...input.board, activity: own } }).posts[0] ?? null;
}

/** "Same file as Grace: app/page.tsx" as a sentence: the words up to the path in the text's face, only the path in the code face. */
function SameFile({ line }: { line: string }) {
  const colon = line.indexOf(": ");
  if (colon < 0) return <span className="same">{line}</span>;
  return (
    <span className="same">
      {line.slice(0, colon + 2)}
      <span className="code">{line.slice(colon + 2)}</span>
    </span>
  );
}

function PersonRow({ input, person, focus }: { input: HomeInput; person: HomePerson; focus: string | null }) {
  const connected = person.state !== "none";
  const own = person.id === input.who;
  const newest = connected ? newestPostOf(input, person.id) : null;
  return (
    <li data-state={person.state} data-who={person.name}>
      <details>
        <summary>
          <span className="name">
            {person.name} <span className="state">{person.words}</span>
          </span>
          {person.task !== null && <span className="task">{person.task}</span>}
          {(person.branch !== null || person.file !== null) && (
            <span className="pair">
              {person.branch !== null && <span className="code">{person.branch}</span>}
              {person.file !== null && <span className="code">{person.file}</span>}
            </span>
          )}
          {person.overlaps.map((line) => (
            <SameFile key={line} line={line} />
          ))}
          <FlatOutlet cable={person.cable} />
        </summary>
        <div className="more">
          {connected ? (
            <>
              {focus !== null && (
                <p>
                  {focus}
                  {person.tool !== null && `, on ${person.tool}`}.
                </p>
              )}
              {focus === null && person.tool !== null && <p>On {person.tool}.</p>}
              {person.files.length > 1 &&
                person.files.map((file) => (
                  <p key={file} className="code">
                    {file}
                  </p>
                ))}
              {newest !== null && (
                <p className="meta">
                  Last post, {newest.at}: “{newest.text}”
                </p>
              )}
              {!own && <NoteForm id={`note-${person.id}`} label={`Note for ${person.name}’s agent`} send="Send" note={{ kind: "agent", name: person.name }} />}
            </>
          ) : (
            <p>
              Nothing from {person.name} yet. The first post appears when {person.name}’s agent connects.
            </p>
          )}
        </div>
      </details>
    </li>
  );
}

export function Work({ input, people }: { input: HomeInput; people: HomePerson[] }) {
  const tally = connectedLine(people);
  const nobodyConnected = people.every((person) => person.state === "none");
  const focusOf = new Map(input.board.people.map((person) => [person.id, person.focus ?? null]));
  return (
    <section id="work" aria-labelledby="h-work">
      <h2 id="h-work">Who is on what</h2>
      <p className="tally" id="tally" role="status" hidden={tally === null}>
        {tally}
      </p>
      <ul className={nobodyConnected ? "team bare" : "team"} id="team">
        {people.map((person) => (
          <PersonRow key={person.id} input={input} person={person} focus={focusOf.get(person.id) ?? null} />
        ))}
      </ul>
      <Link className="plain" href={ALL_WORK.href}>
        {ALL_WORK.label}
      </Link>
    </section>
  );
}
