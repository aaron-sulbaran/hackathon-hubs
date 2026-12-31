import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import "./look.css";

// The shell every response shares, the 404 page included, so it carries no
// team data and no event name: those live in app/(hub)/layout.tsx, behind the
// unlock cookie.

// Both faces are files in app/fonts/, under the SIL Open Font License, with
// their notices in app/fonts/OFL.txt. next/font takes only values written out
// in the call, so the range the files cover is spelled out in each.
// While a file loads, Archivo is stood in for by next/font's scaled Arial, so the
// big numbers and headings do not jump. Martian Mono gets no such stand-in: code
// is never proportional, and the system's own monospace is nearly as wide.
const archivo = localFont({
  src: "./fonts/archivo-latin.woff2",
  variable: "--font-archivo",
  weight: "100 900",
  style: "normal",
  display: "swap",
  declarations: [
    { prop: "font-stretch", value: "62% 125%" },
    { prop: "unicode-range", value: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD" },
  ],
});
const martianMono = localFont({
  src: "./fonts/martian-mono-latin.woff2",
  variable: "--font-martian-mono",
  weight: "400",
  style: "normal",
  display: "swap",
  adjustFontFallback: false,
  declarations: [
    { prop: "font-stretch", value: "75%" },
    { prop: "unicode-range", value: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD" },
  ],
});

export const metadata: Metadata = {
  title: "Team hub",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fffcf8" },
    { media: "(prefers-color-scheme: dark)", color: "#1a2238" },
  ],
};

// Runs before the first paint. Entrance animations (the greeting's reveal, the
// map's swarm) start hidden, so they are allowed only when the page is visible
// and motion is welcome, and switched off after 2.4s or when the tab hides.
const ENTRANCE_GUARD = `(function(){try{var d=document.documentElement;if(document.visibilityState!=="visible"||matchMedia("(prefers-reduced-motion: reduce)").matches)return;d.setAttribute("data-entrance","");var off=function(){d.removeAttribute("data-entrance")};setTimeout(off,2400);document.addEventListener("visibilitychange",function(){if(document.visibilityState!=="visible")off()})}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${archivo.variable} ${martianMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: ENTRANCE_GUARD }} />
      </head>
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
