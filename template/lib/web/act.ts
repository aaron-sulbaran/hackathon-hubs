import type { WebEventInput } from "./event-input";
import type { HubEvent } from "./types";

// The save behind every button on the board, as a plain function. One guard
// per control keeps a second press while a save is out from posting again.

export type ActState = { status: "idle" } | { status: "sending" } | { status: "sent" } | { status: "error"; message: string };

export interface SaveGuard {
  busy: boolean;
}

export interface ActDeps {
  who: string | null;
  writesOff: string | null;
  post: (input: WebEventInput) => Promise<{ data: HubEvent; error: null } | { data: null; error: string }>;
  openPicker: () => void;
  setState: (state: ActState) => void;
  onSaved: () => void;
}

export function newSaveGuard(): SaveGuard {
  return { busy: false };
}

export async function actOnce(guard: SaveGuard, deps: ActDeps, input: Omit<WebEventInput, "by">): Promise<boolean> {
  if (guard.busy) return false;
  if (deps.writesOff) {
    deps.setState({ status: "error", message: deps.writesOff });
    return false;
  }
  if (deps.who === null) {
    deps.openPicker();
    deps.setState({ status: "error", message: "Pick who you are first, then try again." });
    return false;
  }
  guard.busy = true;
  try {
    deps.setState({ status: "sending" });
    const result = await deps.post({ ...input, by: deps.who });
    if (result.error !== null) {
      deps.setState({ status: "error", message: result.error });
      return false;
    }
    deps.setState({ status: "sent" });
    deps.onSaved();
    return true;
  } catch {
    deps.setState({ status: "error", message: "No connection. Try again in a moment." });
    return false;
  } finally {
    guard.busy = false;
  }
}
