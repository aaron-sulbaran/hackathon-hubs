import { describe, expect, it } from "vitest";
import { laneToShow, laneVersion, type PickedLane } from "@/lib/web/move-lane";

// Which lane the "Move to" menu shows. `version` names the server data the card
// was drawn from, so a pick lasts exactly until data that includes the save arrives.

const picked: PickedLane = { lane: "in_flight", version: "v1" };

describe("laneToShow", () => {
  it("shows the item's lane when nothing was picked", () => {
    expect(laneToShow(null, "up_next", "v1")).toBe("up_next");
  });

  it("shows the picked lane while the card still holds the data it was picked on", () => {
    // Saving, saved but not refreshed yet, and a refresh that does not hold the save all look like this.
    expect(laneToShow(picked, "needs_human", "v1")).toBe("in_flight");
  });

  it("follows the item once newer data arrives, even when its lane is the one it started in", () => {
    // Someone blocked the item again right after the move: the lane is back where it was.
    expect(laneToShow(picked, "needs_human", "v2")).toBe("needs_human");
  });

  it("follows the item once newer data arrives with yet another lane", () => {
    expect(laneToShow(picked, "done", "v2")).toBe("done");
  });
});

describe("laneVersion", () => {
  const before = ["1799902800000-ada-k3x9", "1799903100000-grace-zz99"];

  it("is the same for the same item and history, so a refresh without news changes nothing", () => {
    expect(laneVersion("t-a3f9", before)).toBe(laneVersion("t-a3f9", [...before]));
  });

  it("changes when an event lands at the end of the history", () => {
    expect(laneVersion("t-a3f9", [...before, "1799903160000-ada-m2n3"])).not.toBe(laneVersion("t-a3f9", before));
  });

  it("changes when an event lands but does not sort last", () => {
    // A teammate's clock runs ahead, so their note is stamped later than a save made after it.
    // The save sorts into the middle; the last entry is still the teammate's note.
    const after = [before[0], "1799902860000-ada-m2n3", before[1]];
    expect(after.at(-1)).toBe(before.at(-1));
    expect(laneVersion("t-a3f9", after)).not.toBe(laneVersion("t-a3f9", before));
  });

  it("differs between two items with the same history ids, so a pick never carries over", () => {
    expect(laneVersion("t-b7c2", before)).not.toBe(laneVersion("t-a3f9", before));
  });

  it("works for an item with no history", () => {
    expect(laneVersion("t-a3f9", [])).not.toBe(laneVersion("t-b7c2", []));
  });
});
