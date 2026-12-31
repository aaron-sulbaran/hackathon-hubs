import { describe, expect, it } from "vitest";
import { laneToShow, type PickedLane } from "@/lib/web/move-lane";

// Which lane the "Move to" menu shows. `version` names the server data the card
// was drawn from (the item's id and its latest history entry), so a pick lasts
// exactly until data that includes the save arrives.

const picked: PickedLane = { lane: "in_flight", version: "t-a3f9:1799902800000-ada-k3x9" };

describe("laneToShow", () => {
  it("shows the item's lane when nothing was picked", () => {
    expect(laneToShow(null, "up_next", "t-a3f9:1799902800000-ada-k3x9")).toBe("up_next");
  });

  it("shows the picked lane while the card still holds the data it was picked on", () => {
    // Saving, saved but not refreshed yet, and a refresh that does not hold the save all look like this.
    expect(laneToShow(picked, "needs_human", "t-a3f9:1799902800000-ada-k3x9")).toBe("in_flight");
  });

  it("follows the item once newer data arrives, even when its lane is the one it started in", () => {
    // Someone blocked the item again right after the move: the lane is back where it was.
    expect(laneToShow(picked, "needs_human", "t-a3f9:1799902860000-grace-p0q1")).toBe("needs_human");
  });

  it("follows the item once newer data arrives with the picked lane", () => {
    expect(laneToShow(picked, "in_flight", "t-a3f9:1799902860000-ada-m2n3")).toBe("in_flight");
  });

  it("never carries a pick over to another item", () => {
    expect(laneToShow(picked, "done", "t-b7c2:1799902800000-ada-k3x9")).toBe("done");
  });
});
