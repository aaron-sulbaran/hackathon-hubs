import { describe, expect, it } from "vitest";
import { actOnce, newSaveGuard, type ActDeps, type ActState } from "@/lib/web/act";
import type { HubEvent } from "@/lib/web/types";

// The save behind every button on the board, as a plain function, so "one press
// is one event" can be checked without a browser page.

const saved: HubEvent = { v: 1, id: "1799902800000-ada-k3x9", at: "2027-01-14T05:00:00.000Z", by: "ada", via: "web", type: "item.add", title: "Record the backup demo", data: {} };
const input = { type: "item.add" as const, title: "Record the backup demo" };

type PostResult = Awaited<ReturnType<ActDeps["post"]>>;

/** A stand-in for the page: counts posts, lets the test decide when each one answers. */
function page(overrides: Partial<ActDeps> = {}) {
  const posts: Array<{ input: Parameters<ActDeps["post"]>[0]; answer: (result: PostResult) => void; fail: (error: Error) => void }> = [];
  const states: ActState[] = [];
  let pickerOpened = 0;
  let refreshes = 0;
  const deps: ActDeps = {
    who: "ada",
    writesOff: null,
    post: (posted) =>
      new Promise<PostResult>((resolve, reject) => {
        posts.push({ input: posted, answer: resolve, fail: reject });
      }),
    openPicker: () => {
      pickerOpened += 1;
    },
    setState: (state) => {
      states.push(state);
    },
    onSaved: () => {
      refreshes += 1;
    },
    ...overrides,
  };
  return { deps, posts, states, pickerOpened: () => pickerOpened, refreshes: () => refreshes };
}

describe("actOnce", () => {
  it("posts one event when the same control is pressed twice at once", async () => {
    const guard = newSaveGuard();
    const { deps, posts, states, refreshes } = page();
    const first = actOnce(guard, deps, input);
    const second = actOnce(guard, deps, input);

    // The second press ends at once, saves nothing, and leaves the receipt alone.
    expect(await second).toBe(false);
    expect(posts).toHaveLength(1);
    expect(posts[0]?.input).toEqual({ ...input, by: "ada" });
    expect(states).toEqual([{ status: "sending" }]);

    posts[0]?.answer({ data: saved, error: null });
    expect(await first).toBe(true);
    expect(posts).toHaveLength(1);
    expect(states).toEqual([{ status: "sending" }, { status: "sent" }]);
    expect(refreshes()).toBe(1);
  });

  it("holds the guard for every press that arrives while a save is out, not only the second", async () => {
    const guard = newSaveGuard();
    const { deps, posts } = page();
    const first = actOnce(guard, deps, input);
    const others = await Promise.all([actOnce(guard, deps, input), actOnce(guard, deps, input), actOnce(guard, deps, input)]);
    expect(others).toEqual([false, false, false]);
    expect(posts).toHaveLength(1);
    posts[0]?.answer({ data: saved, error: null });
    expect(await first).toBe(true);
  });

  it("opens again after a save that worked", async () => {
    const guard = newSaveGuard();
    const { deps, posts } = page();
    const first = actOnce(guard, deps, input);
    posts[0]?.answer({ data: saved, error: null });
    expect(await first).toBe(true);

    const again = actOnce(guard, deps, input);
    expect(posts).toHaveLength(2);
    posts[1]?.answer({ data: saved, error: null });
    expect(await again).toBe(true);
  });

  it("shows the error and opens again after a save that failed", async () => {
    const guard = newSaveGuard();
    const { deps, posts, states, refreshes } = page();
    const first = actOnce(guard, deps, input);
    posts[0]?.answer({ data: null, error: "GitHub answered 503." });
    expect(await first).toBe(false);
    expect(states).toEqual([{ status: "sending" }, { status: "error", message: "GitHub answered 503." }]);
    expect(refreshes()).toBe(0);

    const again = actOnce(guard, deps, input);
    expect(posts).toHaveLength(2);
    posts[1]?.answer({ data: saved, error: null });
    expect(await again).toBe(true);
    expect(states.at(-1)).toEqual({ status: "sent" });
  });

  it("opens again when the post itself throws", async () => {
    const guard = newSaveGuard();
    const { deps, posts } = page();
    const first = actOnce(guard, deps, input).catch(() => false);
    posts[0]?.fail(new Error("fetch blew up"));
    expect(await first).toBe(false);

    const again = actOnce(guard, deps, input);
    expect(posts).toHaveLength(2);
    posts[1]?.answer({ data: saved, error: null });
    expect(await again).toBe(true);
  });

  it("keeps one guard per control, so a comment never blocks a claim", async () => {
    const commentGuard = newSaveGuard();
    const claimGuard = newSaveGuard();
    const { deps, posts } = page();
    const comment = actOnce(commentGuard, deps, { type: "comment", ref: "t-a3f9", title: "On it" });
    const claim = actOnce(claimGuard, deps, { type: "item.claim", ref: "t-a3f9", title: "Claimed: Record the backup demo" });
    expect(posts).toHaveLength(2);
    posts[0]?.answer({ data: saved, error: null });
    posts[1]?.answer({ data: saved, error: null });
    expect(await Promise.all([comment, claim])).toEqual([true, true]);
  });

  it("says why and saves nothing while web writes are off, without holding the guard", async () => {
    const guard = newSaveGuard();
    const off = page({ writesOff: "Saving from the web is off for this hub." });
    expect(await actOnce(guard, off.deps, input)).toBe(false);
    expect(off.posts).toHaveLength(0);
    expect(off.states).toEqual([{ status: "error", message: "Saving from the web is off for this hub." }]);

    const on = page();
    const next = actOnce(guard, on.deps, input);
    expect(on.posts).toHaveLength(1);
    on.posts[0]?.answer({ data: saved, error: null });
    expect(await next).toBe(true);
  });

  it("asks who you are and saves nothing when nobody is picked, without holding the guard", async () => {
    const guard = newSaveGuard();
    const nobody = page({ who: null });
    expect(await actOnce(guard, nobody.deps, input)).toBe(false);
    expect(nobody.posts).toHaveLength(0);
    expect(nobody.pickerOpened()).toBe(1);
    expect(nobody.states).toEqual([{ status: "error", message: "Pick who you are first, then try again." }]);

    const picked = page();
    const next = actOnce(guard, picked.deps, input);
    expect(picked.posts).toHaveLength(1);
    picked.posts[0]?.answer({ data: saved, error: null });
    expect(await next).toBe(true);
  });
});
