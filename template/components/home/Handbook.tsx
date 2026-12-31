import Link from "next/link";
import type { HomeHandbookRow } from "@/lib/web/home";
import { BookRows } from "./BookRows";

// "Handbook": the five pages a team reads first, each a row that opens to the
// page's first lines and leads to the page itself.

export function Handbook({ rows }: { rows: HomeHandbookRow[] }) {
  return (
    <section id="handbook" aria-labelledby="h-book">
      <h2 id="h-book">Handbook</h2>
      <BookRows>
        {rows.map((row) => (
          <li key={row.slug}>
            <details>
              <summary>{row.label}</summary>
              <div className="more">
                <ul>
                  {row.lines.map((line, index) => (
                    <li key={index}>{line}</li>
                  ))}
                </ul>
                <Link className="plain" href={`/kb/${row.slug}`}>
                  Open the page
                </Link>
              </div>
            </details>
          </li>
        ))}
      </BookRows>
      <Link className="plain" href="/kb">
        All pages
      </Link>
    </section>
  );
}
