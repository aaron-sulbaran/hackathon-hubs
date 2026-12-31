import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { snapshotFromFiles } from "@/lib/web/source";
import { writeToGitHub } from "@/lib/web/write";
import type { HubEvent } from "@/lib/web/types";

const event: HubEvent = { v: 1, id: "1799902800000-ada-k3x9", at: "2027-01-14T05:00:00.000Z", by: "ada", via: "web", type: "comment", ref: "t-a3f9", title: "hi", data: {} };

describe("writeToGitHub", () => {
  beforeEach(() => {
    process.env.HUB_REPO = "team/hub";
    process.env.HUB_WRITE_TOKEN = "test-token";
  });
  afterEach(() => {
    delete process.env.HUB_REPO;
    delete process.env.HUB_WRITE_TOKEN;
  });

  it("retries a 409 and writes one new file under the UTC date", async () => {
    const calls: string[] = [];
    const statuses = [409, 502, 201];
    const fake = (async (url: string) => {
      calls.push(url);
      const status = statuses.shift() ?? 201;
      return new Response("{}", { status });
    }) as unknown as typeof fetch;
    const result = await writeToGitHub(event, fake, 0);
    expect(result).toEqual({ data: "events/2027-01-14/1799902800000-ada-k3x9.json", error: null });
    expect(calls).toHaveLength(3);
    expect(calls[0]).toBe("https://api.github.com/repos/team/hub/contents/events/2027-01-14/1799902800000-ada-k3x9.json");
  });

  it("does not retry a permission error and says which token", async () => {
    let count = 0;
    const fake = (async () => {
      count += 1;
      return new Response("{}", { status: 403 });
    }) as unknown as typeof fetch;
    const result = await writeToGitHub(event, fake, 0);
    expect(count).toBe(1);
    expect(result.error).toMatch(/HUB_WRITE_TOKEN/);
  });

  // GitHub can store the file while its reply is lost. The next try then gets a
  // 422 (the path exists and no sha was sent). Reading the path back tells a
  // save that worked from one that did not.
  const contentsUrl = "https://api.github.com/repos/team/hub/contents/events/2027-01-14/1799902800000-ada-k3x9.json";
  type Call = { url: string; method: string; authorization: string | null };
  type Answer = number | "no answer";

  function fakeGitHub(puts: Answer[], readBack: () => Response) {
    const calls: Call[] = [];
    const fetcher = (async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ url, method, authorization: new Headers(init?.headers).get("Authorization") });
      if (method !== "PUT") return readBack();
      const answer = puts.shift() ?? 201;
      if (answer === "no answer") throw new Error("socket closed");
      return new Response("{}", { status: answer });
    }) as unknown as typeof fetch;
    return { calls, fetcher };
  }

  it.each<[string, Answer]>([
    ["a 502", 502],
    ["no answer", "no answer"],
  ])("counts %s then a 422 as saved when the file is there with this event's id", async (_name, first) => {
    const { calls, fetcher } = fakeGitHub([first, 422], () => new Response(`${JSON.stringify(event, null, 2)}\n`, { status: 200 }));
    const result = await writeToGitHub(event, fetcher, 0);
    expect(result).toEqual({ data: "events/2027-01-14/1799902800000-ada-k3x9.json", error: null });
    expect(calls.map((call) => call.method)).toEqual(["PUT", "PUT", "GET"]);
    expect(calls[2]?.url.split("?")[0]).toBe(contentsUrl);
    expect(calls[2]?.authorization).toBe("Bearer test-token");
  });

  it("reports the 422 when the file is not there after all", async () => {
    const { calls, fetcher } = fakeGitHub([502, 422], () => new Response("{}", { status: 404 }));
    const result = await writeToGitHub(event, fetcher, 0);
    expect(result).toEqual({ data: null, error: "GitHub answered 422." });
    expect(calls.map((call) => call.method)).toEqual(["PUT", "PUT", "GET"]);
  });

  it("reports the 422 when the file at that path holds a different event", async () => {
    const other = { ...event, id: "1799902800000-ada-zzzz" };
    const { fetcher } = fakeGitHub([502, 422], () => new Response(JSON.stringify(other), { status: 200 }));
    const result = await writeToGitHub(event, fetcher, 0);
    expect(result).toEqual({ data: null, error: "GitHub answered 422." });
  });

  it("reports the 422 when the read-back itself fails or is not JSON", async () => {
    const broken = fakeGitHub([502, 422], () => new Response("<html>bad gateway</html>", { status: 200 }));
    expect(await writeToGitHub(event, broken.fetcher, 0)).toEqual({ data: null, error: "GitHub answered 422." });
    const down = fakeGitHub([502, 422], () => {
      throw new Error("socket closed");
    });
    expect(await writeToGitHub(event, down.fetcher, 0)).toEqual({ data: null, error: "GitHub answered 422." });
  });
});

describe("snapshotFromFiles", () => {
  it("sorts files into events, kb, and team, keeping unreadable events as rejects", () => {
    const snapshot = snapshotFromFiles(
      new Map([
        ["team.json", '{"people":[{"id":"ada"}]}'],
        ["kb/prompt.md", "# Prompt"],
        ["events/2027-01-14/a.json", '{"v":1}'],
        ["events/2027-01-14/b.json", "{broken"],
      ]),
    );
    expect(snapshot.team).toEqual({ people: [{ id: "ada" }] });
    expect(Object.keys(snapshot.kb)).toEqual(["kb/prompt.md"]);
    expect(snapshot.events[0]).toEqual({ file: "events/2027-01-14/a.json", event: { v: 1 } });
    expect(snapshot.events[1]?.error).toMatch(/unreadable/);
  });
});
