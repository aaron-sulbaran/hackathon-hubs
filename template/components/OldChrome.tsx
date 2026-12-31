"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { isHomePath } from "@/lib/web/home";

// The older pages keep their header, their tabs and the room under them for
// the tab bar. The home page brings its own, so on its path none of the three
// is there.

/** The old header or the old tabs: on every path but the home page's. */
export function OldChrome({ children }: { children: ReactNode }) {
  return isHomePath(usePathname()) ? null : <>{children}</>;
}

/** The page itself, with the room for the old tab bar under it on every path but the home page's. */
export function OldPageRoom({ children }: { children: ReactNode }) {
  return isHomePath(usePathname()) ? <>{children}</> : <div className="pb-20 md:pb-8">{children}</div>;
}
