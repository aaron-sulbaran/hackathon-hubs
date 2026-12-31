"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { isConnectPath } from "@/lib/web/connect";
import { isHomePath } from "@/lib/web/home";
import { isPostsPath } from "@/lib/web/posts-page";

// The older pages keep their header, their tabs and the room under them for
// the tab bar. The home page, the connect screen and the page of all posts
// bring their own header, so on their paths none of the three is there.

const bringsItsOwnHeader = (pathname: string) => isHomePath(pathname) || isConnectPath(pathname) || isPostsPath(pathname);

/** The old header or the old tabs: on every path but those. */
export function OldChrome({ children }: { children: ReactNode }) {
  return bringsItsOwnHeader(usePathname()) ? null : <>{children}</>;
}

/** The page itself, with the room for the old tab bar under it on every path but those. */
export function OldPageRoom({ children }: { children: ReactNode }) {
  return bringsItsOwnHeader(usePathname()) ? <>{children}</> : <div className="pb-20 md:pb-8">{children}</div>;
}
