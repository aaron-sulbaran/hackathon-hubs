import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { Bar, Tabs } from "@/components/home/Bar";
import { Days } from "@/components/posts/Days";
import { Whose } from "@/components/posts/Whose";
import { SESSION_COOKIE } from "@/lib/web/auth";
import { sessionAllows } from "@/lib/web/gate";
import { getHub } from "@/lib/web/get-hub";
import { CANNOT_READ, CANNOT_SAVE, headerLine, homeNeeds, pageInput, WHO_COOKIE, whoFrom } from "@/lib/web/home";
import { nameToPick } from "@/lib/web/people";
import { postsPage, type PostsQuery } from "@/lib/web/posts-page";
import "../home.css";
import "../deep.css";

export const dynamic = "force-dynamic";

/** The page's own color, for the browser's bars around it. */
export const viewport: Viewport = { themeColor: "#1F1F1D" };

interface PostsProps {
  searchParams: Promise<PostsQuery>;
}

/** The tab names the event, so like the layout's own title it is only there for a visitor who may see the hub. */
export async function generateMetadata({ searchParams }: PostsProps): Promise<Metadata> {
  const jar = await cookies();
  if (!(await sessionAllows(jar.get(SESSION_COOKIE)?.value))) return {};
  const { board, agenda, nowIso, config } = await getHub();
  const page = postsPage(pageInput({ board, agenda, nowIso }, null), await searchParams);
  return { title: `${page.title}, ${config.event.name}` };
}

// Every post of the team and their agents, 50 on a page. Whose posts and from where
// is in the address, so each view is a link and works without a script. Every word
// comes from the page's data (lib/web/posts-page.ts); the parts in components/posts
// only lay it out.

export default async function AllPostsPage({ searchParams }: PostsProps) {
  // The layout's check does not keep this page from rendering, so the page asks for itself before it loads the hub.
  const jar = await cookies();
  if (!(await sessionAllows(jar.get(SESSION_COOKIE)?.value))) notFound();
  const { board, agenda, nowIso, config, error, writesOff } = await getHub();
  const who = whoFrom(
    jar.get(WHO_COOKIE)?.value,
    board.people.map((person) => person.id),
  );
  const input = pageInput({ board, agenda, nowIso }, who);
  const page = postsPage(input, await searchParams);
  const count = homeNeeds(input).length;
  const team = board.people.map((person) => ({ id: person.id, name: nameToPick(person, board.people), focus: person.focus ?? null }));

  return (
    <div className="hub flat deep">
      <Bar eventName={config.event.name} line={headerLine(input)} who={who} people={team} count={count} lit="posts" />
      <main>
        <h1>{page.title}</h1>
        {error !== null ? (
          <p className="wrong">
            {CANNOT_READ}
            <small>{error}</small>
          </p>
        ) : (
          <>
            {writesOff !== null ? (
              <p className="meta cannot">{CANNOT_SAVE}</p>
            ) : (
              <noscript>
                <p className="meta cannot">{CANNOT_SAVE}</p>
              </noscript>
            )}
            <div className="grid">
              <Whose whose={page.whose} />
              <Days page={page} activity={board.activity} who={who} />
            </div>
          </>
        )}
      </main>
      <Tabs count={count} lit="posts" />
    </div>
  );
}
