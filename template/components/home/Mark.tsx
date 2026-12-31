// The mark in the header, in its two sizes: the text of the look's two files, each
// handed to the browser as a data address, so no route and no public file is needed.
// Another version of the mark is a swap of this one file.

const MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="Hackathon Hubs"><path fill="#FFE600" d="M13 1h38a3 3 0 0 1 3 3v26a3 3 0 0 1-3 3h-38a3 3 0 0 1-3-3v-26a3 3 0 0 1 3-3zM4.4 35.6h55.2a2.4 2.4 0 0 1 2.4 2.4v2.6a2.4 2.4 0 0 1-2.4 2.4h-55.2a2.4 2.4 0 0 1-2.4-2.4v-2.6a2.4 2.4 0 0 1 2.4-2.4z"/><path fill="#141412" d="M21.3 6.2h4.7v12h-4.7zM38 8.8h4.7v9.4h-4.7zM27.8 21.6h8.4v3.4a4.2 4.2 0 0 1-8.4 0z"/><path fill="none" stroke="#FF5CA6" stroke-width="3.7" d="M13 43V48.8a2.6 2.6 0 0 1-2.6 2.6H2"/><path fill="#FF5CA6" d="M9.7 43h6.6a0.9 0.9 0 0 1 0.9 0.9v2.8a0.9 0.9 0 0 1-0.9 0.9h-6.6a0.9 0.9 0 0 1-0.9-0.9v-2.8a0.9 0.9 0 0 1 0.9-0.9z"/><path fill="none" stroke="#22B2F0" stroke-width="3.7" d="M32 43V52.5a4 4 0 0 1-4 4H2"/><path fill="#22B2F0" d="M28.7 43h6.6a0.9 0.9 0 0 1 0.9 0.9v2.8a0.9 0.9 0 0 1-0.9 0.9h-6.6a0.9 0.9 0 0 1-0.9-0.9v-2.8a0.9 0.9 0 0 1 0.9-0.9z"/><path fill="none" stroke="#19BE6B" stroke-width="3.7" d="M51 43V57.6a4 4 0 0 1-4 4H2"/><path fill="#19BE6B" d="M47.7 43h6.6a0.9 0.9 0 0 1 0.9 0.9v2.8a0.9 0.9 0 0 1-0.9 0.9h-6.6a0.9 0.9 0 0 1-0.9-0.9v-2.8a0.9 0.9 0 0 1 0.9-0.9z"/></svg>`;

/** The plain mark, without the cords: the body, and the face on it. */
const SMALL_BODY = "M11 5.5h42a3 3 0 0 1 3 3v35a3 3 0 0 1-3 3h-42a3 3 0 0 1-3-3v-35a3 3 0 0 1 3-3zM4 49.5h56a3 3 0 0 1 3 3v2.5a3 3 0 0 1-3 3h-56a3 3 0 0 1-3-3v-2.5a3 3 0 0 1 3-3z";
const SMALL_FACE = "M20.2 12h5.4v15.5h-5.4zM38.4 15.3h5.4v12.2h-5.4zM27.2 32h9.6v4a4.8 4.8 0 0 1-9.6 0z";

const MARK_SMALL = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="Hackathon Hubs"><path fill="#FFE600" d="${SMALL_BODY}"/><path fill="#141412" d="${SMALL_FACE}"/></svg>`;

const asAddress = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;

export function Mark() {
  return (
    <picture>
      <source media="(max-width: 760px)" srcSet={asAddress(MARK_SMALL)} />
      {/* A plain img: the picture is a data address, so there is nothing for next/image to fetch. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={asAddress(MARK)} width={40} height={40} alt="" />
    </picture>
  );
}

/** On a page that stands on the look's ground: the plain mark in every size, since the cords' colors would not hold there. Drawn in place, so the page's styles color it. */
export function MarkOnGround() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <path fill="#141412" d={SMALL_BODY} />
      <path fill="#FFE600" d={SMALL_FACE} />
    </svg>
  );
}
