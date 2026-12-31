import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { ConnectScreen } from "@/components/connect/ConnectScreen";
import { Scene } from "@/components/connect/Scene";
import { SESSION_COOKIE } from "@/lib/web/auth";
import { connectView, COPIED_COOKIE } from "@/lib/web/connect";
import { sessionAllows } from "@/lib/web/gate";
import { getHub } from "@/lib/web/get-hub";
import { WHO_COOKIE, whoFrom } from "@/lib/web/home";
import { writesToDisk } from "@/lib/web/source";
import "../home.css";
import "./connect.css";

export const dynamic = "force-dynamic";

/** The look's ground, for the browser's bars around the page. */
export const viewport: Viewport = { themeColor: "#FFE600" };

/** The tab names the event, so like the layout's own title it is only there for a visitor who may see the hub. */
export async function generateMetadata(): Promise<Metadata> {
  if (!(await sessionAllows((await cookies()).get(SESSION_COOKIE)?.value))) return {};
  const { config } = await getHub();
  return { title: `Connect your agent, ${config.event.name}` };
}

// The connect screen: a person copies one line, pastes it into their coding agent,
// and the page shows when the agent has posted. Which step they are at and every
// word come from the page's data (lib/web/connect.ts). The layout asks for a fresh
// render every so often, and that is how the page learns of the post.

export default async function ConnectPage() {
  // The layout's check does not keep this page from rendering, so the page asks for itself before it loads the hub.
  const jar = await cookies();
  if (!(await sessionAllows(jar.get(SESSION_COOKIE)?.value))) notFound();
  const { board, config, repo, nowIso, from, error } = await getHub();
  const view = connectView({
    board,
    nowMs: Date.parse(nowIso),
    who: whoFrom(
      jar.get(WHO_COOKIE)?.value,
      board.people.map((person) => person.id),
    ),
    copied: jar.get(COPIED_COOKIE)?.value,
    // A deployed board with no token reads the copy it was built with, and never sees a new post.
    seesPosts: from === "github" || writesToDisk(),
    event: config.event.name,
    slug: config.event.slug,
    repo,
    owner: config.hub.owner || null,
    readable: error === null,
  });
  return (
    <ConnectScreen view={view} eventName={config.event.name}>
      <Scene name={view.name} cable={view.cable} />
    </ConnectScreen>
  );
}
